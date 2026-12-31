# ספרדית למשפחה

A Hebrew web app for a family learning Spanish on their phones: lessons, a Spanish–Hebrew dictionary, quizzes and exams, a personal review area with spaced repetition, a progress chart against a goal plan, and a calendar of Spanish and Madrid holidays with vocabulary.

Plain static files with no build step: open `index.html`, or deploy the folder as-is (for example on Vercel with framework preset "Other").

- `vocab.js`: words and phrases, `[id, Spanish, Hebrew, note, topic-word flag]`
- `lessons.js`: 28 lessons (two levels) with goals, grammar notes and fill-in exercises
- `events.js`: holidays and events in Spain, plus birthday phrases
- `app.js`: the app
- `api/sync.js`: Vercel function for shared family progress

Progress is saved in the browser of each device (localStorage). Use the backup code in the profile screen to move it to another device.

## Shared family progress (optional)

On Vercel, connect an Upstash for Redis database to the project and add an environment variable `FAMILY_CODE` (8 characters or more), then redeploy. Each phone asks for the code once. Without these, the app keeps working with progress on each device only.
