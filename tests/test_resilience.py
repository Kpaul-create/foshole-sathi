import pytest
from src.server.accounts import Login, Problem
from src.server.farm_store import FarmStore


def test_recovery_rotation_isolated_and_revoked(tmp_path):
    db = Login(tmp_path)
    a,b = db.create(), db.create()
    old,other = db.register(a), db.register(b)
    code = db.new_private_code(a.uid)
    updated = db.new_private_code(a.uid)
    for bad in (None, {}, 0, "abc", code):
        with pytest.raises(Problem, match="bad_code"):
            db.recover_session(bad)
    assert db.authenticate(old)==a.uid
    fresh = db.recover_session(updated)
    assert db.authenticate(old) is None
    assert db.authenticate(other)==b.uid
    assert db.authenticate(fresh)==a.uid
    db.logout(fresh)
    assert db.authenticate(fresh) is None
    db.delete(a.uid)
    with pytest.raises(Problem,match="bad_code"):
        db.recover_session(updated)


@pytest.mark.parametrize("points",[
    [[22,88],[22.001,88.002],[22,88.002],[22.002,88]],
    [[22,88],[22.002,88],[22.001,88],[22,88.02]],
    [[22,88],[26,88],[22,88.001]],
    [[22,88],[float("nan"),88],[22,88.001]],
    [[22,88],[True,88],[22,88.001]],
    [[22,88],[22.000000001,88],[22,88.001]],
])
def test_reject_bad_polygons(points):
    with pytest.raises(Problem,match="geometry"):
        FarmStore._geometry(points)


def test_concave_closed_outline_preserves_vertices():
    points=[[22,88],[22.003,88],[22.001,88.001],[22.002,88.003],[22,88.003]]
    assert FarmStore._geometry(points+[points[0]]) == points
