import io
import unittest
from pathlib import Path
from analysis import CATEGORY_COLORS, LogError, parse_csv
from app import app

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def log(rows, headers="Date,Week,TimeStamp,FINANCE,HOUSE"):
    return (headers + "\n" + rows).encode("utf-8")


class AnalysisTests(unittest.TestCase):
    def test_long_activity_notes_preserve_final_paragraph(self):
        notes = "Activity notes " * 150 + "\nFinal paragraph preserved."
        import csv
        content = io.StringIO()
        writer = csv.writer(content)
        writer.writerow(["Date", "TimeStamp", "HOUSE"])
        writer.writerow(["2026-10-04", "08:00 - 09:00", notes])
        data = parse_csv(content.getvalue().encode("utf-8"))
        self.assertTrue(data["notes_complete"])
        self.assertEqual(data["entries"][0]["notes"], notes)


    def test_provided_files_reconcile(self):
        for period, days, entries, expected in (("midweek", 4, 4, 4), ("week", 7, 7, 7)):
            data = parse_csv((FIXTURES / f"sample-{period}.csv").read_bytes(), period)
            self.assertEqual(data["entry_count"], entries)
            self.assertEqual(data["day_count"], days)
            self.assertEqual(data["active_categories"], 2)
            self.assertEqual(data["total_minutes"], expected * 60)
            self.assertAlmostEqual(sum(c["minutes"] for c in data["categories"]), data["total_minutes"])
            self.assertAlmostEqual(sum(day["minutes"] for day in data["days"]), data["total_minutes"])
            self.assertAlmostEqual(sum(c["percent"] for c in data["categories"]), 100)
            self.assertEqual(data["overlap_minutes"], 0)
            self.assertEqual({c["name"]: c["color"] for c in data["categories"]}, CATEGORY_COLORS)

    def test_multiple_categories_share_duration(self):
        data = parse_csv(log('9/27/2026,Sun,09:00 AM - 11:00 AM,Work,Clean\n'))
        values = {c["name"]: c["minutes"] for c in data["categories"]}
        self.assertEqual(values["FINANCE"], 60)
        self.assertEqual(values["HOUSE"], 60)
        self.assertEqual(data["total_minutes"], 120)
        self.assertEqual(data["average_minutes"], 120 / 7)

    def test_note_sections_preserve_category_boundaries_and_literal_separators(self):
        first='## Verification\n\nLiteral separator · ## inside this category.'
        second='## Components\nPico W\nAT24C02'
        import csv
        source=io.StringIO(newline='')
        writer=csv.writer(source)
        writer.writerow(['Date','TimeStamp','TRAINING/CODING','HOUSE'])
        writer.writerow(['2026-10-31','10:00 - 11:30',first,second])
        data=parse_csv(source.getvalue().encode())
        self.assertEqual(data['entries'][0]['note_sections'],[
            {'category':'TRAINING/CODING','text':first},{'category':'HOUSE','text':second}])
        self.assertEqual(data['entries'][0]['notes'],first+' · '+second)
        self.assertEqual(data['total_minutes'],90)
        anonymous=parse_csv(source.getvalue().encode(),include_notes=False)
        self.assertEqual(anonymous['entries'][0]['note_sections'],[])
        self.assertEqual(anonymous['entries'][0]['notes'],'')

    def test_overlaps_and_duplicates_are_visible(self):
        data = parse_csv(log('9/27/2026,Sun,09:00 - 11:00,Work,\n9/27/2026,Sun,10:00 - 12:00,,Clean\n'))
        self.assertEqual(data["total_minutes"], 240)
        self.assertEqual(data["occupied_minutes"], 180)
        self.assertEqual(data["overlap_minutes"], 60)

    def test_overnight_window_and_day_split(self):
        content = log('9/27/2026,Sun,09:00 - 10:00,Work,\n9/30/2026,Wed,11:00 PM - 01:00 AM,Work,\n')
        week = parse_csv(content, "week")
        mid = parse_csv(content, "midweek")
        self.assertEqual(week["total_minutes"], 180)
        self.assertEqual(week["days"][3]["minutes"], 60)
        self.assertEqual(week["days"][4]["minutes"], 60)
        self.assertEqual(mid["total_minutes"], 120)

    def test_period_exclusion(self):
        data = parse_csv(log('9/27/2026,Sun,09:00 - 10:00,Work,\n10/2/2026,Fri,09:00 - 12:00,,Clean\n'), "midweek")
        self.assertEqual(data["entry_count"], 1)
        self.assertEqual(data["excluded_entries"], 1)
        self.assertEqual(data["total_minutes"], 60)

    def test_quoted_multiline_and_alias(self):
        content = log('9/27/2026,Sun,09:00 - 10:00,"Reading,\nthen listening"\n', "Date,Week,TimeStamp,TOEIC/TOFEL")
        data = parse_csv(b"\xef\xbb\xbf" + content)
        self.assertEqual(data["categories"][0]["name"], "TOEIC/TOEFL")
        self.assertIn("\n", data["entries"][0]["notes"])

    def test_unlogged_is_not_made_up(self):
        data = parse_csv(log('9/27/2026,Sun,09:00 - 10:00,Work,\n9/28/2026,Mon,09:00 - 10:00,,\n'))
        self.assertEqual(data["logged_days"], 1)
        self.assertFalse(data["days"][1]["has_entries"])
        self.assertTrue(any("uncategorized" in message for message in data["warnings"]))

    def test_blank_template_slots_outside_week_do_not_define_its_boundaries(self):
        activities = '10/18/2026,Sun,09:00 - 10:00,Work,\n10/24/2026,Sat,23:00 - 01:00,,Clean\n'
        placeholders = '10/11/2026,Sun,08:30 - 09:30,,\n10/25/2026,Sun,08:30 - 09:30,,\n'
        for period in ("week", "midweek"):
            with self.subTest(period=period):
                baseline = parse_csv(log(activities), period)
                data = parse_csv(log(placeholders + activities), period)
                for field in ("start_date", "end_date", "entry_count", "total_minutes", "days", "categories"):
                    self.assertEqual(data[field], baseline[field])
                self.assertEqual([{k:v for k,v in entry.items() if k != 'id'} for entry in data['entries']],
                                 [{k:v for k,v in entry.items() if k != 'id'} for entry in baseline['entries']])
                self.assertTrue(any("2 uncategorized entries" in warning for warning in data["warnings"]))
        with self.assertRaisesRegex(LogError, "Upload one Sunday"):
            parse_csv(log(activities + '10/25/2026,Sun,08:30 - 09:30,Next week,\n'))
        with self.assertRaisesRegex(LogError, "No categorized time entries"):
            parse_csv(log(placeholders))

    def test_bad_data_rejected(self):
        for content in (
            b"Wrong,Headers\n1,2",
            log('9/27/2026,Sun,no time,Work,\n'),
            log('bad date,Sun,09:00 - 10:00,Work,\n'),
            log('9/27/2026,Sun,09:00 - 09:00,Work,\n'),
            log('9/27/2026,Sun,09:00 - 10:00,Work,\n10/4/2026,Sun,09:00 - 10:00,Work,\n'),
            log('9/27/2026,Sun,09:00 - 10:00,Work,Extra,More\n'),
        ):
            with self.subTest(content=content):
                with self.assertRaises(LogError):
                    parse_csv(content)


class WebTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_home_health_and_assets(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        self.assertEqual(self.client.get("/health").json["status"], "ok")
        for path in ("/static/app.js", "/static/style.css", "/static/favicon.svg"):
            with self.client.get(path) as response:
                self.assertEqual(response.status_code, 200)

    def test_upload_api_both_files(self):
        for period in ("week", "midweek"):
            content = (FIXTURES / f"sample-{period}.csv").read_bytes()
            response = self.client.post("/api/analyze", data={"period": period,"file": (io.BytesIO(content),"week.csv")})
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json["is_demo"])
            self.assertEqual(response.json["period"], period)
            self.assertEqual(response.headers["Cache-Control"], "no-store")

    def test_upload_accepts_next_sunday_blank_template_slot(self):
        content = log('10/18/2026,Sun,09:00 - 10:00,Work,\n10/24/2026,Sat,10:00 - 11:00,,Clean\n10/25/2026,Sun,08:30 - 09:30,,\n')
        response = self.client.post('/api/analyze', data={'period':'week', 'file':(io.BytesIO(content),'week.csv')})
        self.assertEqual(response.status_code, 200)
        self.assertEqual((response.json['start_date'],response.json['end_date']), ('2026-10-18','2026-10-24'))
        self.assertEqual(response.json['entry_count'],2)
        self.assertEqual(response.json['total_minutes'],120)

    def test_demo_omits_personal_notes(self):
        for period in ("week", "midweek"):
            response = self.client.get(f"/api/demo/{period}")
            self.assertEqual(response.status_code, 200)
            self.assertTrue(all(not entry["notes"] for entry in response.json["entries"]))

    def test_export_attachment_reconciles_and_preserves_color(self):
        import csv
        response = self.client.post("/api/export", data={"demo":"week","period":"week","colors":'{"FINANCE":"#2255AA"}'})
        self.assertEqual(response.status_code,200)
        self.assertIn("attachment",response.headers["Content-Disposition"])
        rows = list(csv.DictReader(io.StringIO(response.data.decode("utf-8-sig"))))
        self.assertEqual(sum(float(row["Hours"]) for row in rows),7.0)
        self.assertEqual(next(row["Color"] for row in rows if row["Category"] == "FINANCE"),"#2255AA")
        self.assertEqual(self.client.post("/api/export",data={"demo":"week","period":"week","colors":"[]"}).status_code,400)

    def test_uploaded_export_does_not_execute_category_formulas(self):
        import csv
        content = log('9/27/2026,Sun,09:00 - 10:00,Work\n',"Date,Week,TimeStamp,=dangerous")
        response = self.client.post("/api/export",data={"period":"week","file":(io.BytesIO(content),"week.csv")})
        rows = list(csv.DictReader(io.StringIO(response.data.decode("utf-8-sig"))))
        self.assertEqual(next(row["Category"] for row in rows if float(row["Hours"]) > 0),"'=dangerous")

    def test_upload_errors(self):
        self.assertEqual(self.client.post("/api/analyze").status_code, 400)
        self.assertEqual(self.client.post("/api/analyze",data={"file":(io.BytesIO(b"bad"),"bad.csv")}).status_code,400)
        self.assertEqual(self.client.post("/api/analyze",data={"file":(io.BytesIO(b"bad"),"bad.txt")}).status_code,400)
        self.assertEqual(self.client.post("/api/analyze",data={"file":(io.BytesIO(b"x"*(5*1024*1024+1)),"big.csv")}).status_code,413)
        self.assertEqual(self.client.get("/api/demo/unknown").status_code,400)

    def test_data_cannot_be_executed(self):
        content = log('9/27/2026,Sun,09:00 - 10:00,"<script>alert(1)</script>",\n')
        response = self.client.post("/api/analyze",data={"file":(io.BytesIO(content),"week.csv")})
        self.assertEqual(response.status_code,200)
        self.assertIn("<script>",response.json["entries"][0]["notes"])
        self.assertIn("script-src 'self'", response.headers["Content-Security-Policy"])


if __name__ == "__main__":
    unittest.main()
