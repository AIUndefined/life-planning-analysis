import io
import tempfile
import unittest
from pathlib import Path
from app import app
import shared_store

CSV = b'Date,TimeStamp,HOUSE\n2026-10-04,08:00 - 09:00,First device\n'


class SharedUploadTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.previous = app.config['SHARED_DB']
        app.config['SHARED_DB'] = Path(self.folder.name) / 'shared.sqlite3'
        self.first, self.second = app.test_client(), app.test_client()

    def tearDown(self):
        app.config['SHARED_DB'] = self.previous
        self.folder.cleanup()

    def upload(self, content=CSV, period='week', name='shared.csv'):
        return self.first.post('/api/analyze', data={'period': period, 'share': 'true',
                               'file': (io.BytesIO(content), name)})

    def test_other_device_and_reopened_storage_read_latest(self):
        self.assertIsNone(self.second.get('/api/shared').json['latest_period'])
        saved = self.upload().json
        self.assertTrue(saved['shared'])
        self.assertEqual(self.second.get('/api/shared/week').json, saved)
        self.assertEqual(shared_store.load(app.config['SHARED_DB'], 'week'), saved)
        newer = self.upload(CSV.replace(b'08:00 - 09:00', b'08:00 - 11:00'), name='new.csv').json
        self.assertGreater(newer['shared_revision'], saved['shared_revision'])
        self.assertEqual(self.second.get('/api/shared/week').json['total_minutes'], 180)
        self.assertEqual(self.second.get('/api/shared/week').headers['Cache-Control'], 'no-store')

    def test_bad_upload_does_not_replace_and_periods_are_independent(self):
        saved = self.upload().json
        self.assertEqual(self.upload(b'wrong,data\n1,2').status_code, 400)
        self.assertEqual(self.second.get('/api/shared/week').json, saved)
        mid = self.upload(period='midweek', name='mid.csv').json
        manifest = self.second.get('/api/shared').json
        self.assertEqual(manifest['latest_period'], 'midweek')
        self.assertEqual(set(manifest['uploads']), {'week', 'midweek'})
        self.assertEqual(self.second.get('/api/shared/week').json, saved)
        self.assertEqual(self.second.get('/api/shared/midweek').json, mid)

    def test_shared_export_needs_no_browser_file_and_demo_keeps_upload(self):
        saved = self.upload().json
        self.second.get('/api/demo/week')
        self.assertEqual(self.second.get('/api/shared/week').json, saved)
        exported = self.second.post('/api/export', data={'shared': 'true', 'period': 'week'})
        self.assertEqual(exported.status_code, 200)
        self.assertIn('attachment', exported.headers['Content-Disposition'])
        self.assertIn(b'HOUSE,1.0000', exported.data)
        exported.close()

    def test_analysis_without_share_does_not_publish_browser_cache(self):
        self.first.post('/api/analyze', data={'file': (io.BytesIO(CSV), 'local.csv')})
        self.assertEqual(self.second.get('/api/shared/week').status_code, 404)

    def test_legacy_analysis_recovers_category_sections_without_rewriting_storage(self):
        import csv,json
        source=io.StringIO(newline='')
        writer=csv.writer(source)
        writer.writerow(['Date','TimeStamp','TRAINING/CODING','HOUSE'])
        writer.writerow(['2026-10-04','08:00 - 09:00','## Work\nKeep · ## literally.','## Parts\nPico\nEEPROM'])
        saved=self.upload(source.getvalue().encode()).json
        legacy=json.loads(json.dumps(saved))
        for entry in legacy['entries']:del entry['note_sections']
        with shared_store.connect(app.config['SHARED_DB']) as connection:
            connection.execute('UPDATE uploads SET analysis=?',(json.dumps(legacy),))
            before=tuple(connection.execute('SELECT revision,updated_at,content,analysis FROM uploads').fetchone())
        self.assertEqual(self.second.get('/api/shared/week').json,saved)
        with shared_store.connect(app.config['SHARED_DB']) as connection:
            after=tuple(connection.execute('SELECT revision,updated_at,content,analysis FROM uploads').fetchone())
        self.assertEqual(after,before)
