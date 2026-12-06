import re

import yaml

import openapi


def test_spec_schemas_match_models():
    assert openapi.current() == openapi.render(), "run: uv run python openapi.py"


def test_spec_refs_resolve():
    spec = yaml.safe_load(openapi.spec())
    defined = set(spec["components"]["schemas"])
    used = set(re.findall(r"#/components/schemas/(\w+)", openapi.spec()))
    assert used <= defined
