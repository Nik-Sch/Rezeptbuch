from flask import request
from pydantic import BaseModel, ValidationError
from pydantic_core import PydanticCustomError

from rezeptbuch.errors import ApiError

# error types whose message is shown as is; TOO_LARGE answers 413
TOO_LARGE = "too_large"
USER_MESSAGE = "user_message"


def tooLarge(message: str) -> PydanticCustomError:
    # messages are templates, so they go in as a value: braces in them stay literal
    return PydanticCustomError(TOO_LARGE, "{message}", {"message": message})


def userMessage(message: str) -> PydanticCustomError:
    return PydanticCustomError(USER_MESSAGE, "{message}", {"message": message})


def validate[M: BaseModel](model: type[M], data: object) -> M:
    try:
        return model.model_validate(data)
    except ValidationError as e:
        errors = e.errors()
        error = next((x for x in errors if x["type"] == TOO_LARGE), errors[0])
        loc = ".".join(str(part) for part in error["loc"])
        if error["type"] in (TOO_LARGE, USER_MESSAGE):
            message = error["msg"]
        elif not loc:
            # the body itself has the wrong shape; msg would name the model class
            message = (
                "expected a json array"
                if error["type"] == "list_type"
                else "expected a json object"
            )
        else:
            message = f"{loc}: {error['msg']}"
        raise ApiError(413 if error["type"] == TOO_LARGE else 400, message) from None


def body[M: BaseModel](model: type[M], *, force: bool = False) -> M:
    """The json body as model; force parses any content type (sendBeacon's text/plain)."""
    return validate(model, request.get_json(force=force, silent=True))


def args[M: BaseModel](model: type[M]) -> M:
    return validate(model, request.args.to_dict())
