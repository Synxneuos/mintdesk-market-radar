// Load .env before anything reads process.env (Node 21+). The file is git-ignored; never commit a key.
try { process.loadEnvFile('.env'); } catch {}
