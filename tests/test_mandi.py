from datetime import date
import pytest
from src.server.mandi import Prices, identify, leads


@pytest.mark.parametrize("text,slug", [
    ("ধান", "paddy-common"), ("dhan", "paddy-common"), ("বোরো", "paddy-common"),
    ("আমন ধান", "paddy-common"), ("আলু", "potato"), ("Tomato", "tomato"),
    ("unknown", None), ("alu123", None), ("../../tomato?", None),
])
def test_alias(text, slug):
    assert identify(text) == slug


def test_wb_quotes_only():
    def rows(state="West Bengal", price=2400, day="2026-12-17", crop="Paddy(Common)"):
        p = Prices("paddy-common", date(2026,12,19))
        p.feed(f'<tr data-st="{state}" data-date="{day}" data-m="Ghatal APMC" data-d="Paschim Medinipur" data-c="{crop}">' +
               "".join(f'<td data-v="{v}"></td>' for v in ["Ghatal APMC","Paschim Medinipur",2300,2500,price,day]) + "</tr>")
        p.close()
        return p.rows
    assert rows()[0]["modal"] == 2400
    assert not rows("Punjab") and not rows(price=3300) and not rows(crop="Wheat")
    assert not rows(day="2026-12-20") and not rows(day="2026-11-15")


def test_contacts_are_crop_scoped():
    assert leads(22.43,88.50,"paddy-common")[0]["name"] == "Santi Rice Group"
    assert leads(25,88.1,"potato")[0]["name"] == "A Ansari Traders"
    assert leads(26.72,88.4,None)[0]["role"] == "referral"
    assert not any(x["role"] == "purchase" for x in leads(22,88,"jute"))
