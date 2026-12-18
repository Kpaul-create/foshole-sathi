import pytest

from src.server.plot_tools import crop_planning, local_answer


@pytest.mark.parametrize("question", [
    "What should I grow next given my soil, weather and buyer demand?",
    "Which next crop could I trial with low fuel use?",
    "মাটি, আবহাওয়া আর বাজারের চাহিদা দেখে পরের ফসল কী চাষ করব?",
])
def test_request_for_a_plan_skips_single_metric_shortcuts(question):
    assert crop_planning(question)
    context = {"active_plot": {"name": "demo"}, "crop_planning": True,
               "weather_estimates": {"humidity": 86, "temperature": 14}}
    assert local_answer(question, "en", context) is None


@pytest.mark.parametrize("question", [
    "What is market demand?", "Which crop is in my plot?", "How much fuel will I need?",
    "How can I grow vegetables?", "আমার জমির মাটি কেমন?",
])
def test_fact_questions_stay_available_without_ai(question):
    assert not crop_planning(question)
