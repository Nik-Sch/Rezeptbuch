import logging

from rich.console import Console
from rich.logging import RichHandler


def getLogger(name: str) -> logging.Logger:
    logger = logging.getLogger(name)
    logger.handlers = [
        RichHandler(logging.INFO, markup=True, console=Console(width=250))
    ]
    logger.setLevel(logging.INFO)
    return logger
