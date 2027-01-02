"""Run with python3 -B -m unittest sandbox.test_runner from the project root."""

import base64
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from sandbox import runner


class RunnerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        self.capture = self.tmp / ".four-plans-output"
        self.calls = []
        for patcher in (
            patch.object(runner, "CAPTURE_PATH", str(self.capture)),
            patch.object(runner, "aio", side_effect=self.fake_aio),
            patch.object(runner, "start_aio"),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)

    def fake_aio(self, endpoint, **body):
        self.calls.append((endpoint, body))
        completed = subprocess.run(
            ["bash", "-c", body["command"]],
            cwd=self.tmp,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        return {
            "status": "completed",
            "exit_code": completed.returncode,
            "output": (completed.stdout + completed.stderr).decode("utf-8", "replace"),
            "offset": len(completed.stdout),
            "stderr_offset": len(completed.stderr),
        }

    def run_new(self, argv, spill=None):
        state = runner.spill_state({} if spill is None else spill)
        spills = []
        return runner.command(argv, state, spills), spills, state

    def test_short_output_and_literal_arguments_match_old_format(self):
        self.assertEqual(runner.PREVIEW_BYTES, 2000)
        self.assertEqual(runner.command(["echo", "hello"]), "echo\nhello")
        self.assertEqual(runner.command(["true"]), "true 执行成功")
        literal = "a 'b' $(echo expanded); c"
        self.assertEqual(runner.command(["echo", literal]), "echo\n" + literal)
        log, spills, state = self.run_new(["echo", literal])
        self.assertEqual(log, "echo\n" + literal)
        self.assertEqual(spills, [])
        self.assertEqual(state, {"bytes": 1048576, "files": 8, "start": 1})
        log, spills, _ = self.run_new(["true"])
        self.assertEqual(log, "true 执行成功")
        self.assertEqual(spills, [])
        log, spills, _ = self.run_new(["bash", "-c", "echo out; echo err >&2"])
        self.assertEqual(log, "bash\nout\nerr")
        self.assertEqual(spills, [])

    def test_aio_arguments_and_capture_cleanup(self):
        runner.command(["echo", "old"])
        endpoint, body = self.calls[-1]
        self.assertEqual(endpoint, "bash/exec")
        self.assertEqual(body["command"], "exec -- echo old")
        self.assertEqual(body["exec_dir"], "/workspace")
        self.assertEqual(body["session_id"], "job")
        self.assertEqual(body["max_output_length"], 65536)
        log, spills, _ = self.run_new(["echo", "new"])
        endpoint, body = self.calls[-1]
        self.assertEqual(endpoint, "bash/exec")
        self.assertEqual(body["exec_dir"], "/workspace")
        self.assertEqual(body["session_id"], "job")
        self.assertNotIn("max_output_length", body)
        self.assertIn(str(self.capture), body["command"])
        self.assertEqual(log, "echo\nnew")
        self.assertEqual(spills, [])
        self.assertFalse(self.capture.exists())

    def test_long_ascii_output_saves_full_spill(self):
        argv = [sys.executable, "-c", "import sys; sys.stdout.write('a' * 5000)"]
        log, spills, state = self.run_new(argv)
        annotation = (
            "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]"
        )
        self.assertEqual(log, argv[0][:128] + "\n" + "a" * 2000 + "\n" + annotation)
        self.assertLess(len(log), 4096)
        self.assertEqual(len(spills), 1)
        self.assertEqual(spills[0]["name"], "command-output-1.log")
        self.assertEqual(base64.b64decode(spills[0]["base64"]), b"a" * 5000)
        self.assertEqual(state, {"bytes": 1048576 - 5000, "files": 7, "start": 2})

    def test_budget_exhaustion_partial_and_unsaved_annotations(self):
        argv = [sys.executable, "-c", "import sys; sys.stdout.write('a' * 5000)"]
        state = runner.spill_state({"bytes": 6000, "files": 3, "start": 1})
        spills = []
        first = runner.command(argv, state, spills)
        second = runner.command(argv, state, spills)
        third = runner.command(argv, state, spills)
        prefix = argv[0][:128] + "\n" + "a" * 2000 + "\n"
        self.assertEqual(
            first,
            prefix
            + "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertEqual(
            second,
            prefix
            + "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出超过本次回复的保存上限，已保存前 1000 字节为 command-output-2.log，"
            "可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertEqual(
            third,
            prefix
            + "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出未保存（本次回复的输出保存额度已用完）]",
        )
        self.assertEqual(
            [item["name"] for item in spills],
            ["command-output-1.log", "command-output-2.log"],
        )
        self.assertEqual(base64.b64decode(spills[0]["base64"]), b"a" * 5000)
        self.assertEqual(base64.b64decode(spills[1]["base64"]), b"a" * 1000)
        self.assertEqual(state, {"bytes": 0, "files": 1, "start": 3})

    def test_file_budget_and_zero_budgets_skip_spills(self):
        argv = [sys.executable, "-c", "import sys; sys.stdout.write('a' * 5000)"]
        state = runner.spill_state({"files": 1})
        spills = []
        first = runner.command(argv, state, spills)
        second = runner.command(argv, state, spills)
        self.assertIn("完整输出已保存为 command-output-1.log", first)
        self.assertIn("完整输出未保存（本次回复的输出保存额度已用完）", second)
        self.assertEqual([item["name"] for item in spills], ["command-output-1.log"])
        self.assertEqual(base64.b64decode(spills[0]["base64"]), b"a" * 5000)
        self.assertEqual(state, {"bytes": 1048576 - 5000, "files": 0, "start": 2})
        for options in ({"bytes": 0}, {"files": 0}):
            with self.subTest(options=options):
                log, skipped, remaining = self.run_new(argv, options)
                self.assertIn("完整输出未保存（本次回复的输出保存额度已用完）", log)
                self.assertEqual(skipped, [])
                self.assertEqual(remaining["start"], 1)
                self.assertEqual(
                    remaining, runner.spill_state(options)
                )

    def test_failed_command_keeps_spill_and_annotation(self):
        argv = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.write('e' * 5000); sys.exit(7)",
        ]
        state = runner.spill_state({})
        spills = []
        with self.assertRaises(ValueError) as caught:
            runner.command(argv, state, spills)
        annotation = (
            "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]"
        )
        self.assertEqual(
            str(caught.exception), "退出码 7，" + "e" * 2000 + "\n" + annotation
        )
        self.assertEqual(
            spills,
            [
                {
                    "name": "command-output-1.log",
                    "base64": base64.b64encode(b"e" * 5000).decode(),
                }
            ],
        )
        self.assertEqual(state, {"bytes": 1048576 - 5000, "files": 7, "start": 2})

    def test_failed_command_with_empty_preview_still_has_annotation(self):
        argv = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.write(' ' * 5000); sys.exit(7)",
        ]
        state = runner.spill_state({})
        spills = []
        with self.assertRaises(ValueError) as caught:
            runner.command(argv, state, spills)
        self.assertEqual(
            str(caught.exception),
            "退出码 7，\n[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertEqual(len(spills), 1)
        self.assertEqual(base64.b64decode(spills[0]["base64"]), b" " * 5000)
        self.assertEqual(state, {"bytes": 1048576 - 5000, "files": 7, "start": 2})
        with self.assertRaises(ValueError) as caught:
            runner.command(["bash", "-c", "echo fail; exit 7"], runner.spill_state({}), [])
        self.assertEqual(str(caught.exception), "退出码 7，fail")

    def test_utf8_preview_and_saved_output_stay_on_character_boundaries(self):
        argv = [sys.executable, "-c", "import sys; sys.stdout.write('中' * 1000)"]
        log, spills, state = self.run_new(argv)
        self.assertEqual(
            log,
            argv[0][:128]
            + "\n"
            + "中" * 666
            + "\n"
            + "[输出已截断：显示前 2000 字节 / 共 3000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertNotIn("\ufffd", log)
        self.assertEqual(base64.b64decode(spills[0]["base64"]), ("中" * 1000).encode())
        self.assertEqual(state, {"bytes": 1048576 - 3000, "files": 7, "start": 2})

        state = runner.spill_state({"bytes": 2002})
        spills = []
        log = runner.command(argv, state, spills)
        self.assertEqual(
            log,
            argv[0][:128]
            + "\n"
            + "中" * 666
            + "\n"
            + "[输出已截断：显示前 2000 字节 / 共 3000 字节；"
            "完整输出超过本次回复的保存上限，已保存前 2001 字节为 command-output-1.log，"
            "可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertNotIn("\ufffd", log)
        self.assertEqual(base64.b64decode(spills[0]["base64"]), ("中" * 667).encode())
        self.assertEqual(state, {"bytes": 1, "files": 7, "start": 2})

        argv = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.write('a' + '😀' * 501)",
        ]
        state = runner.spill_state({"bytes": 1998})
        spills = []
        log = runner.command(argv, state, spills)
        self.assertEqual(
            log,
            argv[0][:128]
            + "\n"
            + "a"
            + "😀" * 499
            + "\n"
            + "[输出已截断：显示前 2000 字节 / 共 2005 字节；"
            "完整输出超过本次回复的保存上限，已保存前 1997 字节为 command-output-1.log，"
            "可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertNotIn("\ufffd", log)
        self.assertEqual(
            base64.b64decode(spills[0]["base64"]), ("a" + "😀" * 499).encode()
        )
        self.assertEqual(state, {"bytes": 1, "files": 7, "start": 2})

    def test_invalid_utf8_output_is_replaced_in_preview(self):
        argv = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.buffer.write(b'a\\xffb')",
        ]
        log, spills, _ = self.run_new(argv)
        self.assertEqual(log, argv[0][:128] + "\na\ufffdb")
        self.assertEqual(spills, [])

    def test_missing_capture_file_falls_back_to_aio_output(self):
        payload = {
            "status": "completed",
            "exit_code": 0,
            "output": "fallback\n",
            "offset": 9,
            "stderr_offset": 0,
        }
        with patch.object(runner, "aio", return_value=payload):
            log, spills, state = self.run_new(["bash", "-c", "true"])
        self.assertEqual(log, "bash\nfallback")
        self.assertEqual(spills, [])
        self.assertEqual(state, {"bytes": 1048576, "files": 8, "start": 1})
        self.assertFalse(self.capture.exists())

        payload = {
            "status": "completed",
            "exit_code": 7,
            "output": "z" * 5000,
            "offset": 5000,
            "stderr_offset": 0,
        }
        with patch.object(runner, "aio", return_value=payload):
            state = runner.spill_state({})
            spills = []
            with self.assertRaises(ValueError) as caught:
                runner.command(["bash", "-c", "true"], state, spills)
        self.assertEqual(
            str(caught.exception),
            "退出码 7，"
            + "z" * 2000
            + "\n"
            + "[输出已截断：显示前 2000 字节 / 共 5000 字节；"
            "完整输出已保存为 command-output-1.log，可在后续 run_skill 中用 inputs 读取]",
        )
        self.assertEqual(len(spills), 1)
        self.assertEqual(base64.b64decode(spills[0]["base64"]), b"z" * 5000)
        self.assertEqual(state, {"bytes": 1048576 - 5000, "files": 7, "start": 2})

    def test_old_mode_without_spill_keeps_64kb_limit(self):
        with self.assertRaises(ValueError) as caught:
            runner.command([sys.executable, "-c", "print('x' * 66000)"])
        self.assertEqual(str(caught.exception), "命令输出超过 64 KB，请减少打印内容")
        self.assertEqual(self.calls[-1][1]["max_output_length"], 65536)

    def test_spill_state_defaults_clamps_and_validation(self):
        self.assertEqual(runner.spill_state({}), {"bytes": 1048576, "files": 8, "start": 1})
        self.assertEqual(
            runner.spill_state({"bytes": 10, "files": 2}),
            {"bytes": 10, "files": 2, "start": 1},
        )
        self.assertEqual(
            runner.spill_state({"bytes": 0, "files": 0, "start": 2}),
            {"bytes": 0, "files": 0, "start": 2},
        )
        self.assertEqual(
            runner.spill_state({"bytes": 10**9, "files": 99, "start": 5}),
            {"bytes": 1048576, "files": 8, "start": 5},
        )
        invalid = [
            None,
            [],
            "spill",
            1,
            {"bytes": -1},
            {"bytes": True},
            {"bytes": 1.0},
            {"bytes": "1"},
            {"files": -1},
            {"files": True},
            {"files": 1.5},
            {"files": "1"},
            {"start": 0},
            {"start": -1},
            {"start": True},
            {"start": 1.0},
            {"start": "1"},
        ]
        for options in invalid:
            with self.subTest(options=options):
                with self.assertRaises(ValueError):
                    runner.spill_state(options)
                result = runner.run({"spill": options, "job": {"outputs": []}})
                self.assertEqual(list(result), ["log", "spills", "error"])
                self.assertEqual(result["spills"], [])
                self.assertTrue(result["error"])

    def test_response_shapes_for_old_and_new_requests(self):
        old = runner.run({"job": {"outputs": []}})
        self.assertEqual(old, {"log": [], "files": []})
        self.assertEqual(list(old), ["log", "files"])
        self.assertNotIn("spills", old)
        new = runner.run({"spill": {}, "job": {"outputs": []}})
        self.assertEqual(new, {"log": [], "files": [], "spills": []})
        self.assertEqual(list(new), ["log", "files", "spills"])

    def test_failure_response_keeps_logs_spills_and_limits_error(self):
        first = [sys.executable, "-c", "import sys; sys.stdout.write('a' * 5000)"]
        second = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.write('b' * 3000); sys.exit(7)",
        ]
        result = runner.run(
            {
                "spill": {"bytes": 6000, "files": 3, "start": 1},
                "job": {"commands": [first, second], "outputs": []},
            }
        )
        self.assertEqual(list(result), ["log", "spills", "error"])
        self.assertEqual(len(result["log"]), 1)
        self.assertIn("完整输出已保存为 command-output-1.log", result["log"][0])
        self.assertEqual(
            [entry["name"] for entry in result["spills"]],
            ["command-output-1.log", "command-output-2.log"],
        )
        self.assertEqual(base64.b64decode(result["spills"][0]["base64"]), b"a" * 5000)
        self.assertEqual(base64.b64decode(result["spills"][1]["base64"]), b"b" * 1000)
        self.assertEqual(
            result["error"],
            "退出码 7，"
            + "b" * 2000
            + "\n"
            + "[输出已截断：显示前 2000 字节 / 共 3000 字节；"
            "完整输出超过本次回复的保存上限，已保存前 1000 字节为 command-output-2.log，"
            "可在后续 run_skill 中用 inputs 读取]",
        )

    def test_error_truncation_is_2000_old_and_4000_new(self):
        argv = [
            sys.executable,
            "-c",
            "import sys; sys.stdout.write('x' * 2000); sys.exit(7)",
        ]
        old = runner.run({"job": {"commands": [argv], "outputs": []}})
        self.assertEqual(list(old), ["log", "error"])
        self.assertEqual(old["error"], ("退出码 7，" + "x" * 2000)[:2000])
        self.assertEqual(len(old["error"]), 2000)
        new = runner.run({"spill": {}, "job": {"commands": [argv], "outputs": []}})
        self.assertEqual(list(new), ["log", "spills", "error"])
        self.assertEqual(new["error"], "退出码 7，" + "x" * 2000)
        self.assertEqual(len(new["error"]), 2006)
        self.assertEqual(new["spills"], [])
        with patch.object(runner, "execute", side_effect=ValueError("y" * 5000)):
            old = runner.run({"job": {"outputs": []}})
            new = runner.run({"spill": {}, "job": {"outputs": []}})
        self.assertEqual(old, {"log": [], "error": "y" * 2000})
        self.assertEqual(new, {"log": [], "spills": [], "error": "y" * 4000})


if __name__ == "__main__":
    unittest.main()
