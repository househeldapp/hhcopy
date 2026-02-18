"""
WSGI config for HouseHeld project.
"""

import os
from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')

application = get_wsgi_application()
