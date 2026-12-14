"""The sign-up date (sheet date) filter and sort, filters on the project's extra fields read as their type, the
field check Settings runs before a type change, and the one-row-per-screen export."""
import csv
import io
import unittest

from dolphin_tracker.domain.device import ScreenDevice
from dolphin_tracker.domain.field_values import read_date, read_number
from dolphin_tracker.domain.models import FieldDef, Project, ProjectType, Screen, Stop
from dolphin_tracker.domain.schema import validate_schema
from tests.test_stores_api import StoresApiTestCase

SCHEMA = [
    FieldDef(key="visits", label="Visits", type="number", filterable=True),
    FieldDef(key="opened", label="Opened", type="date", filterable=True),
    FieldDef(key="region", label="Region", type="select", options=["North", "South"], filterable=True),
    FieldDef(key="notes_extra", label="Notes extra"),  # text: not a filter
    FieldDef(key="contact", label="Contact", type="phone", filterable=True),  # a yes / no filter: has a value
    FieldDef(key="size_sqft", label="Size", type="number"),  # a number that is not a filter
]


def seed() -> list[Stop]:
    return [
        Stop(uid="a", display_id="S1", store_name="Alpha", addr="1 A St", source_date="2025-01-15",
             fields={"visits": "1,200", "opened": "3/14/2025", "region": "North", "size_sqft": "900",
                     "contact": "555-0100"},
             screens=[Screen(venue_id="DD1", stick_number="K1", status="Completed", has_mount=True,
                             device=ScreenDevice(first_registered="2025-02-01T10:00:00+00:00")),
                      Screen(venue_id="DD2", stick_number="K2", status="Completed")]),
        Stop(uid="b", display_id="S2", store_name="Bravo", addr="2 B St", source_date="2025-03-01",
             fields={"visits": 7, "opened": "2025-01-02", "region": "South", "size_sqft": "10000", "contact": "  "},
             screens=[Screen(venue_id="DD3", status="Upcoming"), Screen(venue_id="DD4", status="Completed")]),
        Stop(uid="c", display_id="S3", store_name="Charlie", addr="3 C St", source_date="soon",
             fields={"visits": "n/a", "opened": "TBD", "region": "West", "contact": "ask Sam"}),
        Stop(uid="d", display_id="S4", store_name="Delta", addr="4 D St",
             screens=[Screen(venue_id="DD5", status="Completed")]),
    ]


class ReadValueTests(unittest.TestCase):
    def test_numbers_written_as_text(self):
        self.assertEqual(read_number("1,200"), 1200)
        self.assertEqual(read_number("$35.50"), 35.5)
        self.assertEqual(read_number("(12)"), -12)
        self.assertEqual(read_number(7), 7)
        for blank in ("", "n/a", None, True, "1.2.3"):
            self.assertIsNone(read_number(blank), blank)

    def test_dates_written_many_ways(self):
        for text in ("2025-03-14", "2025-03-14T09:00:00Z", "3/14/2025", "3/14/25", "Mar 14 2025", "March 14, 2025",
                     "14-Mar-2025", "3/14/2025 9:00 AM"):
            self.assertEqual(read_date(text), "2025-03-14", text)
        for bad in ("TBD", "", "2025-02-30", "Tue", 45000):
            self.assertIsNone(read_date(bad), bad)

    def test_every_field_type_can_be_a_filter(self):
        for type_ in ("text", "phone", "email", "number", "date"):
            self.assertEqual(validate_schema([FieldDef(key="memo", label="Memo", type=type_, filterable=True)]), [])
        self.assertEqual(validate_schema(SCHEMA), [])


class FieldFilterBase(StoresApiTestCase):
    def setUp(self):
        super().setUp()
        self.projects.put(Project(id="p1", name="P", pa="North", project_type=ProjectType.OFFLINE,
                                  field_schema=SCHEMA))
        self.stores.delete_all("p1")
        self.stores.put_many("p1", seed())


class FieldFilterApiTests(FieldFilterBase):
    def test_sign_up_date_range_and_sort(self):
        self.assertEqual(self.uids(source_date_from="2025-02-01"), ["b"])
        self.assertEqual(self.uids(source_date_to="2025-01-15"), ["a"])
        # By the day; text that is no day after the days; no date last, either way.
        self.assertEqual(self.uids(sort="source_date"), ["a", "b", "c", "d"])
        self.assertEqual(self.uids(sort="source_date", dir="desc"), ["c", "b", "a", "d"])

    def test_number_field_read_from_text(self):
        self.assertEqual(self.uids(field="visits:gt:100"), ["a"])
        self.assertEqual(self.uids(field=["visits:gt:5", "visits:lt:10"]), ["b"])
        self.assertEqual(self.uids(field="visits:eq:1200"), ["a"])

    def test_date_field_read_from_text(self):
        self.assertEqual(self.uids(field="opened:from:2025-03-01"), ["a"])
        self.assertEqual(self.uids(field=["opened:from:2025-01-01", "opened:to:2025-01-31"]), ["b"])

    def test_select_field_options_or_together_and_blank(self):
        self.assertEqual(self.uids(field=["region:is:North", "region:is:West"]), ["a", "c"])
        self.assertEqual(self.uids(field="region:is:"), ["d"])

    def test_text_field_has_a_value_yes_or_no(self):
        self.assertEqual(self.uids(field="contact:has:yes"), ["a", "c"])
        self.assertEqual(self.uids(field="contact:has:no"), ["b", "d"])  # spaces only count as no value
        self.assertEqual(self.uids(field=["contact:has:yes", "contact:has:no"]), ["a", "b", "c", "d"])
        options = [(o["value"], o["count"]) for o in self.get("/filters", field="visits:gt:5").json()["fields"]["contact"]]
        self.assertEqual(options, [("yes", 1), ("no", 1)])  # Alpha and Bravo

    def test_refused_filters(self):
        for bad in ("notes_extra:has:yes", "size_sqft:gt:1", "nope:gt:1", "visits:from:2025-01-01", "visits:gt:abc",
                    "opened:from:3/14/2025", "contact:has:maybe", "contact:is:x", "region:has:yes"):
            self.assertEqual(self.get(field=bad).status_code, 400, bad)
        self.assertEqual(self.get(field="Visits:gt:1").status_code, 422)  # shape

    def test_number_sort_by_value_not_text(self):
        # 900 < 10000 as numbers (as text "10000" < "900").
        self.assertEqual(self.uids(sort="fields.size_sqft"), ["a", "b", "c", "d"])
        self.assertEqual(self.uids(sort="fields.visits"), ["b", "a", "c", "d"])  # unreadable "n/a" after numbers

    def test_select_options_with_counts_under_other_filters(self):
        response = self.get("/filters", field="visits:gt:5")
        self.assertEqual(response.status_code, 200, response.text)
        options = [(o["value"], o["count"]) for o in response.json()["fields"]["region"]]
        self.assertEqual(options, [("North", 1), ("South", 1)])  # schema options always listed
        everything = [(o["value"], o["count"]) for o in self.get("/filters").json()["fields"]["region"]]
        self.assertEqual(everything, [("North", 1), ("South", 1), ("West", 1), ("", 1)])
        self.assertNotIn("visits", self.get("/filters").json()["fields"])

    def test_field_check_counts_unreadable_values(self):
        body = self.get("/field-check", key="opened", type="date").json()
        self.assertEqual(body, {"filled": 3, "unreadable": 1, "examples": ["TBD"]})
        self.assertEqual(self.get("/field-check", key="visits", type="number").json()["unreadable"], 1)


class BuiltinFilterTests(FieldFilterBase):
    """Built-in store details switched on as filters in Settings, read as extra fields of the matching type."""

    def setUp(self):
        super().setUp()
        project = self.projects.get("p1")
        self.projects.put(project.model_copy(update={"builtin_filters": [
            "installation_notes", "owner_email", "spot_visible", "cms_details_added", "committed_dolphin_screens",
            "source_date", "outlet_status",
        ]}))
        stops = {stop.uid: stop for stop in self.stores.list_all("p1")}
        stops["a"] = stops["a"].model_copy(update={"installation_notes": "Back office", "spot_visible": True,
                                                   "committed_dolphin_screens": 3, "cms_details_added": True})
        stops["b"] = stops["b"].model_copy(update={"owner_email": "b@x.com", "spot_visible": False,
                                                   "committed_dolphin_screens": 1, "outlet_status": "New"})
        self.stores.delete_all("p1")
        self.stores.put_many("p1", list(stops.values()))

    def test_text_detail_is_yes_or_no(self):
        self.assertEqual(self.uids(field="installation_notes:has:yes"), ["a"])
        self.assertEqual(self.uids(field="installation_notes:has:no"), ["b", "c", "d"])
        self.assertEqual(self.uids(field="owner_email:has:yes"), ["b"])

    def test_checklist_yes_no_and_unknown(self):
        self.assertEqual(self.uids(field="spot_visible:is:Yes"), ["a"])
        self.assertEqual(self.uids(field=["spot_visible:is:No", "spot_visible:is:"]), ["b", "c", "d"])
        self.assertEqual(self.uids(field="cms_details_added:is:No"), ["b", "c", "d"])
        options = [(o["value"], o["count"]) for o in self.get("/filters").json()["fields"]["spot_visible"]]
        self.assertEqual(options, [("Yes", 1), ("No", 1), ("", 2)])

    def test_count_date_and_select_details(self):
        self.assertEqual(self.uids(field="committed_dolphin_screens:gt:2"), ["a"])
        self.assertEqual(self.uids(field="source_date:from:2025-02-01"), ["b"])
        self.assertEqual(self.uids(field="outlet_status:is:New"), ["b"])

    def test_only_switched_on_details_filter(self):
        self.assertEqual(self.get(field="store_ssid:has:yes").status_code, 400)
        self.assertEqual(self.get(field="spot_visible:has:yes").status_code, 400)  # a yes/no is picked, not has

    def test_settings_saves_the_list_and_refuses_others(self):
        ok = self.client.patch("/api/projects/p1", json={"builtin_filters": ["store_ssid", "store_ssid"]})
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(ok.json()["builtin_filters"], ["store_ssid"])
        for bad in (["state"], ["store_name"], ["nope"]):
            self.assertEqual(self.client.patch("/api/projects/p1", json={"builtin_filters": bad}).status_code, 422, bad)


class ScreenExportTests(FieldFilterBase):
    def rows(self, **params) -> list[dict]:
        response = self.get("/export-screens.csv", **params)
        self.assertEqual(response.status_code, 200, response.text)
        return list(csv.DictReader(io.StringIO(response.text)))

    def test_one_row_per_screen_with_store_details_repeated(self):
        rows = self.rows(sort="store_name")
        self.assertEqual([(r["ExtID"] or r["ID"], r["DD code"]) for r in rows],
                         [("S1", "DD1"), ("S1", "DD2"), ("S2", "DD3"), ("S2", "DD4"), ("S3", ""), ("S4", "DD5")])
        first = rows[0]
        self.assertEqual(first["Store name"], "Alpha")
        self.assertEqual(first["Sign-up date"], "2025-01-15")
        self.assertEqual(first["Region"], "North")
        self.assertEqual(first["Stick number"], "K1")
        self.assertEqual(first["Mount"], "wall")
        self.assertEqual(first["First registered"], "2025-02-01T10:00:00+00:00")
        self.assertEqual(rows[1]["Store name"], "Alpha")  # repeated

    def test_follows_store_filters(self):
        # Completed stores: every screen of each (Bravo still has an Upcoming screen, so it is out).
        rows = self.rows(status="Completed")
        self.assertEqual([r["DD code"] for r in rows], ["DD1", "DD2", "DD5"])

    def test_screen_filters_pick_the_screens_themselves(self):
        rows = self.rows(status="Completed", screen_filters="true")
        self.assertEqual([r["DD code"] for r in rows], ["DD1", "DD2", "DD4", "DD5"])

    def test_tab_separated_for_pasting(self):
        response = self.get("/export-screens.csv", format="tsv", dd_code="DD3", screen_filters="true")
        self.assertEqual(response.status_code, 200, response.text)
        header, row = response.text.splitlines()
        self.assertTrue(header.startswith("ID\tExtID\tStore name\t"))
        self.assertIn("\tDD3\t", row)
        self.assertNotIn("attachment", response.headers.get("content-disposition", ""))
