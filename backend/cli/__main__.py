"""Finance OS terminal client — entry point.

    financeos login
    financeos status
    financeos notices --status received
    financeos notice 42
    financeos deadlines
    financeos search "fake invoicing" --mode semantic
    financeos ask "what GST notices are due this week?"
    financeos calendar export -o deadlines.ics

Run `financeos --help` for the full command list. Zero third-party
dependencies — talks to the Finance OS API over stdlib HTTP.
"""
from __future__ import annotations

import argparse
import sys

from . import commands as c
from . import render as r
from .http import ApiClient, ApiError, AuthExpired
from .session import Session

VERSION = "1.0.0"


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="financeos",
        description="Finance OS — compliance operating system, in your terminal.",
    )
    p.add_argument("--version", action="version", version=f"financeos {VERSION}")
    sub = p.add_subparsers(dest="command", metavar="<command>")

    sp = sub.add_parser("login", help="authenticate and store a session")
    sp.add_argument("--email")
    # No --password / --code flags by design: command-line arguments are
    # visible to other users via `ps`/`/proc`. The password is read from
    # an interactive prompt, or for automation from the FINANCEOS_PASSWORD
    # (and FINANCEOS_MFA_CODE) environment variables.
    sp.add_argument("--url", help="API base URL (default http://localhost:8010)")
    sp.set_defaults(fn=c.cmd_login)

    sp = sub.add_parser("logout", help="clear the stored session")
    sp.set_defaults(fn=c.cmd_logout)

    sp = sub.add_parser("whoami", help="show the current session")
    sp.set_defaults(fn=c.cmd_whoami)

    sp = sub.add_parser("clients", help="list your client memberships")
    sp.set_defaults(fn=c.cmd_clients)

    sp = sub.add_parser("use", help="set the active client scope")
    sp.add_argument("client_id", type=int)
    sp.set_defaults(fn=c.cmd_use)

    sp = sub.add_parser("status", aliases=["dashboard"],
                        help="command-center summary for the active client")
    sp.set_defaults(fn=c.cmd_status)

    sp = sub.add_parser("notices", help="list notices")
    sp.add_argument("--status")
    sp.add_argument("--authority")
    sp.add_argument("--limit", type=int, default=25)
    sp.set_defaults(fn=c.cmd_notices)

    sp = sub.add_parser("notice", help="show one notice in detail")
    sp.add_argument("notice_id", type=int)
    sp.set_defaults(fn=c.cmd_notice)

    sp = sub.add_parser("deadlines", help="upcoming and overdue deadlines")
    sp.set_defaults(fn=c.cmd_deadlines)

    sp = sub.add_parser("search", help="cross-entity search")
    sp.add_argument("query")
    sp.add_argument("--mode", choices=["keyword", "semantic", "hybrid"], default="hybrid")
    sp.add_argument("--limit", type=int, default=10)
    sp.set_defaults(fn=c.cmd_search)

    sp = sub.add_parser("agents", help="list the copilot agents")
    sp.set_defaults(fn=c.cmd_agents)

    sp = sub.add_parser("ask", help="ask the AI copilot a question")
    sp.add_argument("question", nargs="+")
    sp.add_argument("--agent", help="agent key (see `financeos agents`)")
    sp.set_defaults(fn=c.cmd_ask)

    sp = sub.add_parser("calendar", help="export deadlines as an .ics file")
    sp.add_argument("action", nargs="?", default="export", choices=["export"])
    sp.add_argument("-o", "--output", help="output path (default financeos-deadlines.ics)")
    sp.set_defaults(fn=c.cmd_calendar)

    sp = sub.add_parser("web", help="open the web app in a browser")
    sp.add_argument("path", nargs="?", help="dashboard path, e.g. /dashboard/compliance")
    sp.set_defaults(fn=c.cmd_web)

    return p


def main(argv: list[str] | None = None) -> int:
    # Behave like a normal Unix filter when piped into `head`/`less`:
    # restore the default SIGPIPE so a closed pipe ends the process
    # quietly instead of raising BrokenPipeError on the final flush.
    try:
        import signal

        signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    except (ImportError, AttributeError, ValueError):
        pass  # not POSIX (e.g. Windows) — fall back to the handler below

    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "command", None):
        parser.print_help()
        return 0

    session = Session.load()
    api = ApiClient(session)
    try:
        return args.fn(args, session, api)
    except AuthExpired as e:
        r.error(e.detail)
        return 2
    except ApiError as e:
        r.error(e.detail if e.status else f"connection failed: {e.detail}")
        return 1
    except KeyboardInterrupt:
        print()
        return 130
    except BrokenPipeError:
        return 0


if __name__ == "__main__":
    sys.exit(main())
