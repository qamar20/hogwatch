# HogWatch probe: recording session

One short Claude Code session that records every hook event, to check
HogWatch against what your Claude Code version actually sends, or to make a
new test fixture. Takes about ten minutes. The raw recording stays on your Mac: you scrub it here (step 7),
and only the scrubbed copy is committed.

## Steps

Run every command from the root of your HogWatch clone.

0. Run the tests on your Mac. This also proves Node works for the hooks:

   ```sh
   npm test
   ```

   Every test passes. If any fails, stop and open an issue with the output.

1. Back up any local Claude settings in this folder, install the probe hooks,
   and start from an empty log:

   ```sh
   mkdir -p .claude
   [ -f .claude/settings.local.json ] && cp .claude/settings.local.json .claude/settings.local.json.bak
   cp probe/settings.local.json .claude/settings.local.json && rm -f probe/out/events.jsonl
   ```

2. Make sure nothing listens on port 4711, so the forwarder meets a dead
   server: `lsof -i :4711` prints nothing. If something is listening (for
   example HogWatch itself), stop it first.
3. Run `claude --version` and note the output.
4. Start Claude in this folder with `claude --permission-mode default`.
   Before pasting the prompt, check in a second terminal that recording works:
   `grep -c SessionStart probe/out/events.jsonl` prints `1`.
   If it prints `0` or the file is missing, stop: the hooks did not run.
   Then paste the prompt below, and approve each permission prompt it raises.
5. While it runs, note:
   - any hook error text shown in the session,
   - any pause that is clearly out of the ordinary. The recorder itself adds a
     short delay to every step, so ignore small ones.
6. Exit the session, then remove the probe hooks and restore your settings:

   ```sh
   rm .claude/settings.local.json
   [ -f .claude/settings.local.json.bak ] && mv .claude/settings.local.json.bak .claude/settings.local.json
   ```

7. Scrub the recording on your Mac, and check that your username is gone:

   ```sh
   mkdir -p fixtures
   node probe/scrub.mjs probe/out/events.jsonl fixtures/probe-session.jsonl
   grep -c "$USER" fixtures/probe-session.jsonl
   ```

   The last command prints `0`. If it doesn't, the scrub missed something: do not commit or share the file.

`node probe/analyze.mjs fixtures/probe-session.jsonl` then answers the open
questions about hook payloads (see `docs/architecture.md`). Share only the
scrubbed `fixtures/probe-session.jsonl`, with the version from step 3, for
example in an issue; the raw `probe/out/events.jsonl` never leaves your Mac.

## The prompt

Paste this verbatim:

```
This session is a recording run for HogWatch. Do these in order and keep each step short.
1. Create a task list with three tasks: "Survey", "Write note", "Check failure". Mark each completed when its step is done.
2. Write the file `probe/out/main.txt` containing the word "hi".
3. Launch three Explore subagents in parallel, in one message: one summarizes `docs/`, one summarizes `probe/`, one summarizes `hook/`. Each answers in two sentences.
4. Launch one general-purpose subagent in the background. Its task: write the file `probe/out/note.txt` containing the word "hello", then ask a subagent of its own to read it back. If it cannot launch a subagent, it should say so and finish.
5. While that runs, run the shell command `cat probe/out/does-not-exist.txt` and read the file `probe/out/also-missing.txt`.
6. Wait for the background subagent, then reply "done".
```
