# Resume Screener

Compares resumes (PDF or DOCX) with a job description and ranks them from 0 to 100.

The AI marks each job requirement as yes, partial or no. Python then calculates the score with fixed points.

## Run it on your computer

1. Install [uv](https://docs.astral.sh/uv/).
2. Copy `.env.example`, rename the copy to `.env`, and add your key from [console.groq.com](https://console.groq.com).
3. Double-click `start_website.bat` on Windows, or run this in the project folder:

       uv run web/server.py

It opens at http://127.0.0.1:8000. The first start needs internet to install packages.

## Put it on Vercel

1. In Vercel, choose **Add New > Project** and import this repository. Keep the detected settings.
2. Under **Environment Variables**, add:
   - `GROQ_API_KEY`: your Groq key
   - `ACCESS_CODE`: a long, hard-to-guess code. Visitors must enter it before they can screen resumes.
3. Select **Deploy**.

After changing a variable, redeploy for it to take effect. Without `ACCESS_CODE`, the site opens but refuses to
screen anything, so strangers can't use up your Groq quota.

## Files

- `resume_parser.py`: backend, AI calls and scoring. On its own it scores the `resumes` folder.
- `web/server.py`: backend, serves the page and handles uploads
- `web/static/`: frontend (`index.html`, `style.css`, `app.js`)
- `.env`: your keys. Never share or upload it.
