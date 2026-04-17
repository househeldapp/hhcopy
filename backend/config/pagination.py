from rest_framework.pagination import PageNumberPagination


class ConfigurablePagination(PageNumberPagination):
    """Allows the client to request a larger page via `?page_size=N`.

    Capped at 1000 so a client can't ask for the whole database.
    """

    page_size_query_param = "page_size"
    max_page_size = 1000
