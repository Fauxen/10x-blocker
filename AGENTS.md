# For AI assistants working in this folder

Read `HANDOFF.md` first: what 10x Blocker is, who it's for, the vision, and where things stand. Then read `CLAUDE.md`: the standing rules, every decision made so far, and the product rules that must not regress. Both apply to any AI, whatever the file name says.

The rules you must not skip, in short:
- No credentials in code, docs or chat.
- The user's browsing data is private: aggregate numbers only, never individual hostnames.
- Ask before anything outward-facing: uploading to the server, pushing, publishing, creating accounts.
- Verify before claiming, and test it yourself rather than asking the user to.
