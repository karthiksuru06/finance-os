"""Tests for app.utils.startup_checks.run_startup_checks (pure function)."""

from types import SimpleNamespace

from app.utils.startup_checks import run_startup_checks


def _settings(**overrides):
    defaults = {
        "FERNET_KEY": "x" * 44,
        "REDIS_SSL_VERIFY": True,
        "DEBUG": False,
        "FRONTEND_URL": "http://localhost:3000",
    }
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def test_clean_config_yields_no_warnings():
    assert run_startup_checks(_settings()) == []


def test_missing_fernet_key_warns():
    warnings = run_startup_checks(_settings(FERNET_KEY=""))
    assert len(warnings) == 1
    assert "FERNET_KEY" in warnings[0]


def test_redis_ssl_verify_disabled_warns():
    warnings = run_startup_checks(_settings(REDIS_SSL_VERIFY=False))
    assert len(warnings) == 1
    assert "REDIS_SSL_VERIFY" in warnings[0]


def test_debug_true_in_prod_like_env_warns():
    warnings = run_startup_checks(
        _settings(DEBUG=True, FRONTEND_URL="https://app.financeos.example.com")
    )
    assert len(warnings) == 1
    assert "DEBUG" in warnings[0]


def test_debug_true_on_localhost_does_not_warn():
    assert run_startup_checks(_settings(DEBUG=True)) == []


def test_multiple_issues_all_reported():
    warnings = run_startup_checks(
        _settings(
            FERNET_KEY="",
            REDIS_SSL_VERIFY=False,
            DEBUG=True,
            FRONTEND_URL="https://app.financeos.example.com",
        )
    )
    assert len(warnings) == 3
