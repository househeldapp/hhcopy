"""
ASGI config for HouseHeld project.
"""

import os
from django.core.asgi import get_asgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'househeld.settings.dev')

application = get_asgi_application()
