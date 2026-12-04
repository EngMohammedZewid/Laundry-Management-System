// Sets a user's password from the command line (the app has no screen for it yet).
//   node scripts/set-password.mjs admin
// Asks for the new password twice without showing it. Reads DATABASE_URL from
// .env.local (or .env.production.local / .env), like `npm start` does.
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import readline from 'node:readline';

for (const file of ['.env.production.local', '.env.local', '.env']) {
  dotenv.config({ path: file, quiet: true });
}

const username = (process.argv[2] ?? '').trim();
if (!username) {
  console.error('Usage: node scripts/set-password.mjs <username>');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Put it in .env.local first.');
  process.exit(1);
}

// One reader for every question, so piped input (two lines) works as well as typing.
const rl = readline.createInterface({ input: process.stdin, terminal: false });
const lines = [];
const waiting = [];
rl.on('line', (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
rl.on('close', () => waiting.splice(0).forEach((resolve) => resolve('')));

/** In a real terminal, typed text is drawn invisible (ANSI "conceal"), then masked. */
function setEcho(on) {
  if (process.stdin.isTTY) process.stdout.write(on ? '\x1b[0m' : '\x1b[8m');
}

function ask(question) {
  process.stdout.write(question);
  setEcho(false);
  return new Promise((resolve) => {
    const done = (answer) => {
      setEcho(true);
      if (process.stdin.isTTY) process.stdout.write('\x1b[1A\x1b[2K' + question + '********\n');
      else process.stdout.write('\n');
      resolve(answer);
    };
    if (lines.length) done(lines.shift());
    else waiting.push(done);
  });
}

const password = await ask(`New password for "${username}": `);
const again = password.length >= 8 ? await ask('Type it again: ') : '';
rl.close();
if (password.length < 8) {
  console.error('The password must be at least 8 characters.');
  process.exit(1);
}
if (again !== password) {
  console.error('The two passwords do not match. Nothing changed.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const hash = await bcrypt.hash(password, 10);
  const result = await client.query(
    'UPDATE users SET password = $1, updated_at = now() WHERE lower(username) = lower($2)',
    [hash, username]
  );
  if (result.rowCount === 0) {
    console.error(`No user named "${username}". Nothing changed.`);
    process.exitCode = 1;
  } else {
    console.log(`Password changed for "${username}".`);
  }
} finally {
  await client.end();
}
