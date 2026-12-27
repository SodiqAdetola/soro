# Python tools for validators (local only)

Some validator adapters run a pinned Python tool as a subprocess (`tools/src/validators/subprocess.ts`):
`python3 -I -m <module>`, with the request as JSON on stdin and the result as JSON on stdout
(`{"verdict": "pass" | "flag" | "fail" | "error", "score": 0..1, "details": [...]}`).

- **Never shipped** in the app, and **not needed in CI**: CI tests use recorded outputs.
- Only tools whose licence audit (R-19) is `cleared` may be listed in `requirements.txt`.
- The child process gets a minimal environment with no proxy settings and `SORO_NO_NETWORK=1`. A
  tool must not use the network; if it would, it must exit non-zero when `SORO_NO_NETWORK` is set.
- A non-zero exit, a timeout or output that is not valid JSON counts as `error`, so the item goes to
  a human reviewer.

## Setup

```sh
python3 -m venv tools/python/.venv
. tools/python/.venv/bin/activate
pip install --require-hashes -r tools/python/requirements.txt
```

Set `VIRTUAL_ENV` (activation does this) so the adapter finds the tools.
