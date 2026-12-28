# Resume Screener

![Python 3.13+](https://img.shields.io/badge/Python-3.13+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Pydantic](https://img.shields.io/badge/Pydantic-E92063?logo=pydantic&logoColor=white)
![Deployed on Vercel](https://img.shields.io/badge/Deployed_on-Vercel-000000?logo=vercel&logoColor=white)

Upload resumes, paste a job description, and get a ranked shortlist with a score out of 100 and the reasons behind it.

The AI only judges whether each job requirement is met. **Plain Python calculates the score**, using fixed weights you can read and change.

**[Live demo](https://resume-screener-iota-virid.vercel.app)** (screening needs an access code, which protects the API quota)

![Three candidates ranked against a software engineering job](docs/shortlist.png)

<sub>All candidates in these screenshots are made up.</sub>

## Features

- **Ranks multiple resumes in one run.** Accepts PDF and DOCX files up to 4 MB each.
- **Explains every score.** Shows matching, partly matching and missing skills, plus the points for each part.
- **Exports to CSV.** Cells are escaped so resume text can't run as a spreadsheet formula.
- **Handles API rate limits.** Shows a countdown, then continues where it stopped.
- **Checks AI output.** Every response is validated with Pydantic and requested once more if it is malformed.
- **Doesn't store resume files.** Uploads are deleted from the server once their text has been read.

## How it works

```mermaid
flowchart LR
    A[Job description] --> B[AI extracts<br/>requirements]
    C[Resume<br/>PDF or DOCX] --> D[Text<br/>extraction] --> E[AI extracts<br/>candidate profile]
    B --> F[AI marks each requirement<br/>yes, partial or no]
    E --> F
    F --> G[Python calculates<br/>the score]
    G --> H[Ranked shortlist]
```

### Scoring

| Part | Weight | How it is measured |
|---|---:|---|
| Required skills | 60 | Average across all required skills |
| Preferred skills | 20 | Average across all preferred skills |
| Education | 10 | Any one of the accepted degrees is enough |
| Experience | 10 | Candidate's years ÷ minimum years, capped at 1 |

`yes` counts as 1, `partial` as 0.5 and `no` as 0. Parts the job doesn't mention are left out, and the rest are scaled to 100.

In the example below, the job states no minimum experience, so the other three parts share the 100 points.

<img src="docs/score-details.png" alt="Score details for one candidate: matching, partly matching and missing skills, and the points for each part" width="640">

## Tech stack

| Layer | Tools |
|---|---|
| Backend | Python, FastAPI, Pydantic, Uvicorn |
| AI | Groq API with `openai/gpt-oss-120b` |
| File parsing | pypdf, python-docx |
| Frontend | HTML, CSS and JavaScript, with no framework or build step |
| Tooling | uv, Vercel |

## Getting started

You need [uv](https://docs.astral.sh/uv/getting-started/installation/) and an API key from [Groq](https://console.groq.com).

```bash
git clone https://github.com/SHUBH-snippet/Resume-Screener.git
cd Resume-Screener
cp .env.example .env
```

Add your key to `.env`, then start the app:

```bash
uv run web/server.py
```

It opens at <http://127.0.0.1:8000>. The first run installs the dependencies. On Windows, you can double-click `start_website.bat` instead.

### Environment variables

| Name | Required | Purpose |
|---|---|---|
| `GROQ_API_KEY` | Yes | Your Groq API key |
| `ACCESS_CODE` | On Vercel | Code visitors must enter before screening resumes |

### Deploy to Vercel

1. In Vercel, choose **Add New > Project** and import this repository. Keep the detected settings.
2. Add both environment variables. Use a long, hard-to-guess `ACCESS_CODE`.
3. Select **Deploy**. If you change a variable later, redeploy for it to take effect.

Without an `ACCESS_CODE`, the deployed site opens but refuses to screen resumes, so strangers can't use up your quota.

## API

Send the access code in the `X-Access-Code` header if one is set.

| Endpoint | Body | Returns |
|---|---|---|
| `GET /api/config` | None | Whether an access code is needed |
| `POST /api/job` | JSON: `description` | Structured job requirements |
| `POST /api/resume` | Form data: `file`, `job` (the JSON from `/api/job`) | Candidate profile, score and breakdown |

## Project structure

```text
├── resume_parser.py      # File reading, AI calls and scoring
├── web/
│   ├── server.py         # FastAPI app: routes, validation, access control
│   └── static/           # Frontend: index.html, style.css, app.js
├── docs/                 # README images
├── start_website.bat     # One-click start on Windows
└── pyproject.toml        # Dependencies and Vercel entry point
```

## Limitations

- **The AI can make mistakes.** Use the shortlist as a starting point, and read each resume before making a decision.
- **Scanned resumes aren't supported.** The file must contain selectable text.
- **Long resumes are shortened.** Only the first 14,000 characters are scored, and the app says when this happens.
- **Resume text is sent to Groq** for analysis. Get the candidates' consent where your local rules require it.

## Author

**Shubhang Krishan** · [GitHub](https://github.com/SHUBH-snippet) · [LinkedIn](https://www.linkedin.com/in/shubhangkrishan)
