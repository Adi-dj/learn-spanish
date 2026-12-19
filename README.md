# ספרדית למשפחה

A Hebrew web app for a family learning Spanish on their phones: lessons, a Spanish–Hebrew dictionary, quizzes and exams, a personal review area with spaced repetition, a progress chart against a goal plan, and a calendar of Spanish and Madrid holidays with vocabulary.

Plain static files with no build step: open `index.html`, or deploy the folder as-is (for example on Vercel with framework preset "Other").

- `vocab.js`: words and phrases, `[id, Spanish, Hebrew, note, topic-word flag]`
- `lessons.js`: 28 lessons (two levels) with goals, grammar notes and fill-in exercises
- `events.js`: holidays and events in Spain, plus birthday phrases
- `app.js`: the app

Progress is saved in the browser of each device (localStorage). Use the backup code in the profile screen to move it to another device.
