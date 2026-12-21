"""Run with python3 -B -m unittest sandbox.test_deploy from the project root."""

import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from sandbox import deploy


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)

    def test_runner_changes_release_but_not_build_input(self):
        original = self.tmp / "original"
        original.mkdir()
        key, files = deploy.snapshot(original)
        runner = self.tmp / "runner.py"
        runner.write_bytes((original / "aio/runner.py").read_bytes() + b"\n")
        with patch.dict(deploy.FILES, {"aio/runner.py": str(runner)}):
            other, updated = deploy.snapshot(self.tmp)
        self.assertEqual(key, other)
        self.assertEqual([name for name in files if files[name] != updated[name]], ["aio/runner.py"])

    def test_cached_image_sends_only_modified_files_and_skips_empty_upload(self):
        original = self.tmp / "original"
        original.mkdir()
        key, live = deploy.snapshot(original)
        image = "sha256:" + "a" * 64
        receiver = self.tmp / "received.tar"
        capture = [sys.executable, "-c", "import sys; open(sys.argv[1], 'wb').write(sys.stdin.buffer.read())",
                   str(receiver)]
        with patch.object(deploy, "inspect", return_value=(image, f"{image} {key}", live, set())), \
             patch.object(deploy, "build", side_effect=AssertionError("unexpected rebuild")), \
             patch.object(deploy, "remote", return_value=capture):
            deploy.deploy(self.tmp)
            self.assertEqual(receiver.stat().st_size, 0)
            live["aio/runner.py"] = "outdated"
            update = self.tmp / "update"
            update.mkdir()
            deploy.deploy(update)
            with tarfile.open(receiver) as archive:
                self.assertEqual(archive.getnames(), ["aio/runner.py", "upload.sha256"])
                self.assertEqual(archive.extractfile("aio/runner.py").read(), Path("sandbox/runner.py").read_bytes())

    def test_full_and_sparse_oci(self):
        path = self.tmp / "oci/blobs/sha256"
        path.mkdir(parents=True)

        def blob(data):
            sha = deploy.digest(data)
            (path / sha).write_bytes(data)
            return {"digest": "sha256:" + sha, "size": len(data)}

        base, changed, config = map(blob, [b"system", b"python", b"config"])
        manifest = blob(json.dumps({"layers": [base, changed], "config": config}).encode())
        (self.tmp / "oci/oci-layout").write_text('{"imageLayoutVersion":"1.0.0"}')
        (self.tmp / "oci/index.json").write_text(json.dumps({"manifests": [manifest]}))
        image, full = deploy.missing_blobs(self.tmp, set())
        self.assertEqual(image, manifest["digest"])
        self.assertEqual(len(full), 6)
        for name, sha in full.items():
            self.assertEqual(sha, deploy.digest((self.tmp / name).read_bytes()))
        _, partial = deploy.missing_blobs(self.tmp, {base["digest"]})
        self.assertEqual(set(full) - set(partial), {"oci/blobs/" + base["digest"].replace(":", "/")})
        _, repeat = deploy.missing_blobs(self.tmp, {item["digest"] for item in [base, changed, config, manifest]})
        self.assertEqual(set(repeat), {"oci/oci-layout", "oci/index.json"})


if __name__ == "__main__":
    unittest.main()
