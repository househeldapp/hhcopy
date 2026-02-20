from django.test import SimpleTestCase


class SmokeTest(SimpleTestCase):
    """Placeholder test to verify Django project loads correctly."""

    def test_django_settings_loaded(self):
        from django.conf import settings

        assert settings.ROOT_URLCONF == "config.urls"
