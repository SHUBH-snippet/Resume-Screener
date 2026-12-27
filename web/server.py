"""Web server for the resume screener. The screening itself is in ../resume_parser.py.

Run from the project folder:  uv run web/server.py
"""

import math
import os
import secrets
import sys
import tempfile
import threading
import webbrowser
from functools import lru_cache
from pathlib import Path
from urllib.parse import unquote

import groq
import uvicorn
from fastapi import Depends, FastAPI, File, Form, Header, Request, UploadFile
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import resume_parser

HOST, PORT = "127.0.0.1", 8000
MAX_FILE_BYTES = 4 * 1024 * 1024  # Vercel rejects requests over 4.5 MB
MAX_JOB_CHARS = 10_000
MAX_RESUME_CHARS = 14_000  # keeps one request inside Groq's 8,000 tokens/minute limit

# The page shows a countdown and retries on rate limits, so the client shouldn't wait silently.
resume_parser.client = resume_parser.client.with_options(max_retries=0, timeout=60)

# Visitors must enter this code before they can use your Groq quota. Optional on your own computer.
ACCESS_CODE = os.getenv("ACCESS_CODE", "").strip()
ON_VERCEL = bool(os.getenv("VERCEL"))

app = FastAPI(title="Resume Screener", docs_url=None, redoc_url=None, openapi_url=None)


class ScreeningError(Exception):
    """A problem the person using the site can understand and act on."""


class AccessError(Exception):
    """The visitor hasn't given the right access code."""


def check_access(x_access_code: str = Header(default="")):
    if not ACCESS_CODE:
        if ON_VERCEL:  # never run open to the whole internet by accident
            raise AccessError("This site isn't set up yet. Its owner needs to add ACCESS_CODE in Vercel.")
        return
    if not secrets.compare_digest(unquote(x_access_code).strip().encode(), ACCESS_CODE.encode()):
        raise AccessError("That access code isn't right. Ask the site's owner for it.")


class JobRequest(BaseModel):
    description: str


def ask(function, *args):
    """Call the AI, with one retry if its answer isn't the JSON we asked for."""
    for _ in range(2):
        try:
            return function(*args)
        except ValueError:  # includes JSONDecodeError and pydantic's ValidationError
            continue
        except groq.BadRequestError as error:
            if "json_validate_failed" not in str(error):
                raise
    raise ScreeningError("The AI returned an answer we couldn't read. Please try again.")


# If scoring hits the rate limit, the retry reuses the parsed resume instead of paying for it again.
parse_resume = lru_cache(maxsize=32)(resume_parser.parse_resume)


def read_upload(filename: str, data: bytes) -> str:
    suffix = Path(filename).suffix.lower()
    if suffix not in (".pdf", ".docx"):
        raise ScreeningError("Only PDF and DOCX files are supported.")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"resume{suffix}"
        path.write_bytes(data)
        try:
            text = resume_parser.read_resume(path).strip()
        except Exception as error:
            raise ScreeningError("This file couldn't be opened. It may be damaged or password-protected.") from error
    if len(text) < 50:
        raise ScreeningError("No readable text found. If this is a scanned image, export it as a text PDF or DOCX.")
    return text


@app.get("/api/config")
def config():
    return {"access_code_required": bool(ACCESS_CODE) or ON_VERCEL}


@app.post("/api/job", dependencies=[Depends(check_access)])
def job(body: JobRequest):
    description = body.description.strip()
    if len(description) < 40:
        raise ScreeningError("Paste a fuller job description, at least a sentence or two.")
    if len(description) > MAX_JOB_CHARS:
        raise ScreeningError(f"The job description is too long. Keep it under {MAX_JOB_CHARS:,} characters.")
    parsed = ask(resume_parser.analyze_job, description)
    if not (parsed.required_skills or parsed.preferred_skills or parsed.education_requirements or parsed.minimum_experience):
        raise ScreeningError("No skills, education or experience requirements found. Paste the full job post.")
    return parsed


@app.post("/api/resume", dependencies=[Depends(check_access)])
def resume(file: UploadFile = File(), job: str = Form()):
    try:
        parsed_job = resume_parser.JobD.model_validate_json(job)
    except ValidationError as error:
        raise ScreeningError("The job details are invalid. Refresh the page and try again.") from error
    data = file.file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise ScreeningError("This file is larger than 4 MB.")
    text = read_upload(file.filename or "", data)
    candidate = ask(parse_resume, text[:MAX_RESUME_CHARS])
    match = ask(resume_parser.final_score, parsed_job, candidate)
    return {"candidate": candidate, "match": match, "truncated": len(text) > MAX_RESUME_CHARS}


@app.exception_handler(AccessError)
def on_access_error(_: Request, error: AccessError):
    return JSONResponse({"error": str(error)}, status_code=401)


@app.exception_handler(ScreeningError)
def on_screening_error(_: Request, error: ScreeningError):
    return JSONResponse({"error": str(error)}, status_code=422)


@app.exception_handler(groq.RateLimitError)
def on_rate_limit(_: Request, error: groq.RateLimitError):
    try:
        wait = math.ceil(float(error.response.headers.get("retry-after", "20"))) + 1
    except ValueError:
        wait = 20
    return JSONResponse({"error": "The AI service is at its usage limit.", "retry_after": wait}, status_code=429)


@app.exception_handler(groq.AuthenticationError)
def on_bad_key(_: Request, __: groq.AuthenticationError):
    return JSONResponse({"error": "Groq rejected the API key. Check GROQ_API_KEY in the .env file."}, status_code=502)


@app.exception_handler(groq.APIError)
def on_groq_error(_: Request, error: groq.APIError):
    print("Groq error:", error, file=sys.stderr)
    return JSONResponse({"error": "The AI service didn't respond. Check your connection and try again."}, status_code=502)


app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent / "static", html=True))


if __name__ == "__main__":
    if "--no-browser" not in sys.argv:
        threading.Timer(1.5, webbrowser.open, [f"http://{HOST}:{PORT}"]).start()
    uvicorn.run(app, host=HOST, port=PORT)
