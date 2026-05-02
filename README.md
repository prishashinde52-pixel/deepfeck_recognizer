# Deepfake Recognizer

A deployable, local-first web app for reviewing photos and videos for deepfake-style manipulation signals.

## Features

- Photo and video upload
- Local browser analysis with no file upload
- Risk score and verdict
- Signal breakdown for texture noise, compression mismatch, lighting imbalance, and temporal flicker
- Recent report summaries
- Netlify-ready static deployment config

## Run locally

Open `index.html` directly in a browser, or run:

```bash
npm start
```

Then open `http://localhost:5173`.

## Build check

```bash
npm run build
```

This validates that the deploy files exist and the JavaScript parses.

## Deploy to Netlify

1. Push this folder to a GitHub repository.
2. In Netlify, choose **Add new site** and connect the repository.
3. Use these settings:
   - Build command: `npm run build`
   - Publish directory: `.`
4. Deploy.

The included `netlify.toml` already contains those settings.

## Important limitation

This version uses forensic heuristics, not a trained deep-learning model. Treat the score as a review signal, not proof. For production-grade accuracy, add a trained classifier or API backed by datasets such as FaceForensics++, Celeb-DF, and DFDC.
