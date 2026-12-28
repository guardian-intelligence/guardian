"""Local-only client tests with no Keychain or network activity."""
from contextlib import redirect_stderr
import io
from pathlib import Path
import runpy
import unittest
from unittest.mock import Mock, patch

module = runpy.run_path(str(Path(__file__).with_name("anveio-calendar")))
main = module["main"]
start = "2031-02-03T10:30-08:00"
utc = "2031-02-03T18:30:00.000Z"
uid = "522b4cf1-51b2-4cb7-a5fa-a27e3984cf06"


class Agent(unittest.TestCase):
    def test_read(self):
        send = Mock(return_value=[])
        main(["describe"], send)
        send.assert_not_called()
        main(["check", start], send)
        self.assertIn("start=2031-02-03T18%3A30%3A00.000Z", send.call_args.args[0])
        self.assertEqual(len(send.call_args.args), 1)

    def test_reject(self):
        send = Mock()
        for invalid in [[start, utc], [start[:16]], [start.replace("10:30","10:31"), start, "2031-02-03T15:00Z", "2031-02-04T15:00Z"]]:
            with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                main(["invite", *invalid, "--title", "Design"], send)
        send.assert_not_called()

    def test_link(self):
        send = Mock(return_value={"id": uid})
        result = main(["invite", start, "--title", "Design"], send)
        self.assertEqual(result["link"], "https://anveio.com/calendar/i/" + uid)
        send.assert_called_once_with("invites", {"options": [utc], "holdOptions": True, "title": "Design",
                                                "timeZone": "America/Los_Angeles", "lengthInMinutes": 30})

    def test_book(self):
        send = Mock(return_value={"uid": uid, "receiptId": "private", "attendee": "private"})
        result = main(["book", start, "--id", uid, "--name", "Test", "--email", "test@example.test"], send)
        self.assertEqual(send.call_args.args[0], "bookings")
        self.assertEqual(result["uid"], uid)
        self.assertNotIn("private", str(result))

    def test_exact_retry_and_no_redirect(self):
        request = module["request"]
        with patch.dict(request.__globals__, credential=lambda: b"fixture"), \
                patch("ssl.create_default_context"), patch("http.client.HTTPSConnection") as https:
            conn = https.return_value
            conn.getresponse.return_value.status = 302
            for value in [1, 1, 2]:
                with self.assertRaises(SystemExit):
                    request("invites", {"options": [value]})
            keys = [x.args[3]["Idempotency-Key"] for x in conn.request.call_args_list]
            self.assertEqual(len(keys), 3)
            self.assertEqual(keys[0], keys[1])
            self.assertNotEqual(keys[0], keys[2])


if __name__ == "__main__":
    unittest.main()
