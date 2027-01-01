"""The mixer scenario for federation-demo/run.py, which owns the two nodes and their cleanup."""

import json
import os
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent


def execute(dc, docker, project, private, out, bun):
    def bundle():
        subprocess.run(
            ["bun", "build", str(HERE / "reader.ts"), "--target=bun", f"--outfile={private / 'reader.js'}"],
            check=True, capture_output=True, text=True,
        )  # fmt: skip
        for path in (private, private / "reader.js", private / "ca.crt"):
            path.chmod(0o755 if path.is_dir() else 0o644)

    bundle()
    with (out / "seed.stderr").open("w") as errors:
        seeded = dc("exec", "-T", "api-b", "/web10/.venv/bin/python", "/demo/seed.py", stdout=subprocess.PIPE, stderr=errors).stdout
    seed, results = json.loads(seeded), {}

    def read(stage):
        done = subprocess.run(
            docker + ["run", "--rm", "--network", f"{project}_lab", "-v", f"{private / 'reader.js'}:/reader.js:ro",
                      "-v", f"{private / 'ca.crt'}:/ca.crt:ro", "-e", "NODE_EXTRA_CA_CERTS=/ca.crt", "-e", "SEED", "-e", f"STAGE={stage}",
                      bun, "bun", "/reader.js"],
            text=True, capture_output=True, env={"SEED": json.dumps(seed), "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"},
        )  # fmt: skip
        (out / f"{stage}.stderr").write_text(done.stderr)
        assert done.returncode == 0, f"{stage} failed: {done.stderr[-600:]}"
        results[stage] = json.loads(done.stdout)

    # WEB10_MIXER_HOLD=1 keeps both nodes up after a failure: touch "again" in the output folder.
    while True:
        try:
            read("mix")
            break
        except AssertionError as error:
            if os.environ.get("WEB10_MIXER_HOLD") != "1":
                raise
            print(error, flush=True)
            while not (out / "again").exists():
                time.sleep(1)
            (out / "again").unlink()
            bundle()
    seed["cursor"] = results["mix"].pop("cursor")
    dc("stop", "tls-b", capture_output=True)
    read("down")
    dc("start", "tls-b", capture_output=True)
    read("back")
    remove = (
        "import json,os,requests;s=json.loads(os.environ['SEED'])['b_first'];"
        "r=requests.post('http://api-b/v3/groups/members/remove',json={'token':s['token'],'group_id':s['group'],"
        "'member_key':'node-a.federation.test/users/alice'});assert r.status_code==200,r.text"
    )
    dc("exec", "-T", "-e", f"SEED={json.dumps(seed)}", "api-b", "/web10/.venv/bin/python", "-c", remove, capture_output=True)
    read("removed")
    calls = dc("exec", "-T", "tls-a", "cat", "/tmp/certify.log", capture_output=True).stdout.splitlines()
    results["certify_calls_to_home"] = sum("/certify" in line for line in calls)
    results["seed"] = {k: seed[k] for k in ("posts_each", "likes_per_post")}
    (out / "results.json").write_text(json.dumps(results, indent=1))
    print(json.dumps(results, indent=1))
