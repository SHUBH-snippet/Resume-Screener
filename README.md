# Resume Screener

Compares resumes (PDF or DOCX) with a job description and ranks them from 0 to 100.

## Start the website

Double-click `start_website.bat`, or run this in the project folder:

    uv run web/server.py

It opens at http://127.0.0.1:8000. The first start needs internet to install packages.

## Files

- `resume_parser.py`: backend, AI calls and scoring. On its own it scores the `resumes` folder.
- `web/server.py`: backend, serves the page and handles uploads
- `web/static/`: frontend (`index.html`, `style.css`, `app.js`)
- `.env`: your Groq key. Never share or upload it. `.env.example` shows the format.
