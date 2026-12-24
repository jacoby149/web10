import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).with_name('deploy-remote.sh')
DOCKER = '''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
with open(os.environ['CALLS'], 'a') as log:
    print(' '.join(args), file=log)
password = os.environ['SYNTHETIC_PASSWORD']
stack = 'web10-' + os.environ['DEPLOY_ENV']
provider = 'api.dev.web10.app' if stack == 'web10-dev' else 'api.web10.app'
if args[0] == 'inspect':
    current = os.environ.get('CONTAINER_PASSWORD', password)
    print(json.dumps([{'Config': {'Env': ['MINIO_ROOT_PASSWORD=' + current]}}]))
elif args[-3:] == ['ps', '-aq', 'minio']:
    print('synthetic-container')
elif args[-3:] == ['config', '--format', 'json']:
    print(json.dumps({'name': stack, 'services': {
        'minio': {'environment': {'MINIO_ROOT_PASSWORD': password}},
        'api': {'environment': {'PROVIDER': os.environ.get('PROVIDER_OVERRIDE', provider),
                                'CLICKHOUSE_HOST': stack + '-clickhouse',
                                'S3_ENDPOINT': 'http://' + stack + '-minio:9000',
                                'S3_SECRET_KEY': password}}
    }}))
'''


@unittest.skipUnless(shutil.which('flock'), 'deploy host requires util-linux flock')
class DeployRemoteTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.checkout = self.root / 'checkout'
        self.home = self.root / 'home'
        self.ops = self.home / 'web10-ops'
        self.ops.mkdir(parents=True)
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        docker = self.bin / 'docker'
        docker.write_text(DOCKER)
        docker.chmod(0o755)
        self.calls = self.root / 'calls'
        self.checkout.mkdir()
        subprocess.run(['git', 'init', '-q', '-b', 'dev', self.checkout], check=True)
        self.git('config', 'user.email', 'deploy-test@example.invalid')
        self.git('config', 'user.name', 'Deploy test')
        self.git('remote', 'add', 'origin', '.')
        self.deployment = self.checkout / 'ubuntu-deployment'
        (self.deployment / 'scripts').mkdir(parents=True)
        (self.deployment / 'scripts/smoke.sh').write_text('printf "smoke %s\\n" "$1"\n')
        (self.checkout / 'knowledge-base/changelogs').mkdir(parents=True)
        self.changelog = self.checkout / 'knowledge-base/changelogs/CHANGELOG.md'
        self.changelog.write_text('6.40.1 || synthetic\n')
        self.git('add', '.')
        self.git('commit', '-qm', 'fixture')
        self.git('branch', 'main')
        self.sha = self.git('rev-parse', 'HEAD').strip()
        self.env_text = "MINIO_PASSWORD='synthetic sensitive-value +/?='\n"
        (self.ops / 'env.dev').write_text(self.env_text)

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.checkout, text=True)

    def run_deploy(self, **override):
        env = {
            **os.environ, 'PATH': f'{self.bin}:{os.environ["PATH"]}', 'HOME': str(self.home),
            'DEPLOY_ENV': 'dev', 'DEPLOY_ROOT': str(self.checkout), 'DEPLOY_SHA': self.sha,
            'SYNTHETIC_PASSWORD': 'synthetic sensitive-value +/?=', 'CALLS': str(self.calls),
            **override,
        }
        result = subprocess.run(['bash', SCRIPT], text=True, capture_output=True, env=env)
        self.assertNotIn(env['SYNTHETIC_PASSWORD'], result.stdout + result.stderr)
        return result

    def assert_refused(self, result, message):
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(message, result.stderr)
        self.assertNotIn(' up ', self.calls.read_text() if self.calls.exists() else '')

    def test_existing_secret_and_other_environment_are_untouched(self):
        dev = self.deployment / 'env.dev'
        dev.write_text(self.env_text)
        prod = self.deployment / 'env.prod'
        prod.write_text("MINIO_PASSWORD='never change prod'\n")
        (self.ops / 'env.dev').write_text("MINIO_PASSWORD='stale backup'\n")
        result = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(dev.read_text(), self.env_text)
        self.assertEqual(prod.read_text(), "MINIO_PASSWORD='never change prod'\n")
        self.assertIn('smoke dev', result.stdout)
        self.assertIn(' -p web10-dev ', self.calls.read_text())

    def test_only_selected_private_file_is_restored(self):
        result = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        dev = self.deployment / 'env.dev'
        self.assertEqual(dev.read_text(), self.env_text)
        self.assertEqual(dev.stat().st_mode & 0o777, 0o600)
        self.assertFalse((self.deployment / 'env.prod').exists())

    def test_prod_uses_main_and_never_invokes_dev_smoke(self):
        (self.ops / 'env.prod').write_text(self.env_text)
        result = self.run_deploy(DEPLOY_ENV='prod')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('smoke prod', result.stdout)
        self.assertNotIn('smoke dev', result.stdout)
        self.assertFalse((self.deployment / 'env.dev').exists())

    def test_mismatched_credential_is_not_rotated(self):
        self.assert_refused(self.run_deploy(CONTAINER_PASSWORD='different'), 'credential check failed')

    def test_wrong_provider_never_reaches_compose_up(self):
        self.assert_refused(self.run_deploy(PROVIDER_OVERRIDE='api.web10.app'), 'credential check failed')

    def test_stale_event_does_not_deploy_a_different_revision(self):
        self.changelog.write_text('6.40.2 || synthetic\n')
        self.git('commit', '-qam', 'newer tip')
        self.assert_refused(self.run_deploy(), 'no longer the branch tip')

    def test_missing_secrets_do_not_fall_back_to_examples(self):
        (self.ops / 'env.dev').unlink()
        self.assert_refused(self.run_deploy(), 'missing private env.dev')


class SmokeTest(unittest.TestCase):
    def run_smoke(self, served_commit, env='prod', fractal_type='image/jpeg'):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            curl = root / 'curl'
            curl.write_text('''#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$CALLS"
case "$*" in
  *status.json*) printf '{"commit":"%s"}\\n' "$SERVED_COMMIT" ;;
  *hero-fractal.jpg*) printf '200 %s' "$FRACTAL_TYPE" ;;
  *founder-2022.jpg*) printf '200 image/jpeg' ;;
  *logo-lockup-dark.png*) printf '200 image/png' ;;
  *) printf '200' ;;
esac
''')
            curl.chmod(0o755)
            sleep = root / 'sleep'
            sleep.write_text('#!/usr/bin/env bash\nexit 0\n')
            sleep.chmod(0o755)
            calls = root / 'calls'
            result = subprocess.run(['bash', SCRIPT.with_name('smoke.sh'), env], text=True,
                                    capture_output=True, env={**os.environ,
                                    'PATH': f'{root}:{os.environ["PATH"]}', 'CALLS': str(calls),
                                    'GIT_COMMIT': 'deadbee', 'SERVED_COMMIT': served_commit,
                                    'FRACTAL_TYPE': fractal_type})
            text = calls.read_text()
            if env == 'prod':
                self.assertNotIn('.dev.web10.app', text)
                self.assertNotIn('https://dev.web10.app', text)
            self.assertNotIn('/v3/signup', text)
            return result

    def test_prod_smoke_is_read_only_and_requires_expected_revision(self):
        result = self.run_smoke('deadbee')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('deployed commit (deadbee)', result.stdout)

    def test_http_200_with_old_commit_is_not_a_green_deploy(self):
        result = self.run_smoke('badbeef')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('did not serve the expected commit', result.stdout)

    def test_wrong_dev_revision_refuses_signup(self):
        result = self.run_smoke('badbeef', env='dev')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('dev did not serve the expected commit', result.stdout)

    def test_homepage_fallback_html_is_not_an_image(self):
        result = self.run_smoke('deadbee', fractal_type='text/html')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('FAIL homepage fractal', result.stdout)


if __name__ == '__main__':
    unittest.main()
