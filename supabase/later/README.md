# Run by hand, later

Nothing applies these files for you.

| File | What it does |
|---|---|
| `close-old-tea.sql` | Retires the old anonymous Tea for phones that haven't updated. Keeps every take. |
| `undo-close-old-tea.sql` | Puts all of it back exactly. |
| `undo-open.sql` | Turns the open step off without deleting a word. Only before the new app is on phones. |

The open step is `migrations/20261231000100`, `20261231000200`, and `20261231000300`. After any step, run `checks/club-night-go-live.sql`. `tests/backend/go-live.test.mjs` walks an old phone and a new phone through all of it.
