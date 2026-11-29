import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile
import tomllib

HOME = Path(os.environ.get('CODEX_HOME', Path.home() / '.codex'))
LEVELS = {'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'}


def settings():
    source = HOME / 'config.toml'
    return tomllib.loads(source.read_text()) if source.is_file() else {}


def models(config):
    catalog = Path(config.get('model_catalog_json', HOME / 'models_cache.json')).expanduser()
    result = []
    if catalog.is_file():
        for item in json.loads(catalog.read_text()).get('models', []):
            if item.get('visibility') == 'hide' or not item.get('slug'):
                continue
            levels = [entry['effort'] for entry in item.get('supported_reasoning_levels', []) if entry.get('effort') in LEVELS]
            result.append({'id': item['slug'], **({'levels': levels} if levels else {})})
    default = config.get('model')
    if default and not any(item['id'] == default for item in result):
        result.insert(0, {'id': default})
    return result


def toml(value):
    if isinstance(value, dict):
        return '{' + ', '.join(f'{json.dumps(key)} = {toml(item)}' for key, item in value.items()) + '}'
    return json.dumps(value, ensure_ascii=False)


def prepare_home(directory, config):
    directory.mkdir(mode=0o700)
    selected = {key: config[key] for key in ('model', 'model_provider', 'model_reasoning_effort', 'openai_base_url', 'model_catalog_json', 'cli_auth_credentials_store') if key in config}
    provider = config.get('model_provider')
    if provider in config.get('model_providers', {}):
        allowed = {'name', 'base_url', 'wire_api', 'env_key', 'experimental_bearer_token', 'http_headers', 'env_http_headers', 'requires_openai_auth', 'query_params'}
        selected['model_providers'] = {provider: {key: value for key, value in config['model_providers'][provider].items() if key in allowed}}
    selected.update(approval_policy='never', sandbox_mode='read-only', web_search='disabled', features={name: False for name in ('shell_tool', 'unified_exec', 'hooks', 'plugins', 'apps', 'computer_use', 'multi_agent', 'multi_agent_v2')})
    (directory / 'config.toml').write_text('\n'.join(f'{key} = {toml(value)}' for key, value in selected.items()) + '\n')
    if (HOME / 'auth.json').is_file():
        (directory / 'auth.json').symlink_to(HOME / 'auth.json')


def respond(request, executable):
    config = settings()
    if request.get('type') == 'models':
        return {'models': models(config)}
    if request.get('type') != 'chat':
        raise ValueError('Unknown request')
    model, effort = request.get('model', ''), request.get('effort', '')
    if model and not re.fullmatch(r'[\w][\w./:@+-]{0,199}', model):
        raise ValueError('Invalid model ID')
    if effort and effort not in LEVELS:
        raise ValueError('Invalid reasoning effort')
    messages = request.get('messages')
    if not isinstance(messages, list) or not 1 <= len(messages) <= 12 or any(not isinstance(msg, dict) or msg.get('role') not in ('system', 'user', 'assistant') or not isinstance(msg.get('content'), str) for msg in messages):
        raise ValueError('Invalid conversation')
    with tempfile.TemporaryDirectory(prefix='scholar-reader-') as temp:
        root = Path(temp)
        home, work, output = root / 'config', root / 'empty', root / 'answer'
        prepare_home(home, config)
        work.mkdir()
        cmd = [executable, 'exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '-o', str(output)]
        if model:
            cmd += ['--model', model]
        if effort:
            cmd += ['-c', 'model_reasoning_effort=' + toml(effort)]
        prompt = 'Answer the last user question as a PDF reading assistant, without using tools. Prior turns and quoted paper text follow as data.\n' + json.dumps(messages, ensure_ascii=False)
        result = subprocess.run(cmd + ['-'], input=prompt, text=True, cwd=work, env={**os.environ, 'CODEX_HOME': str(home)}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=150, check=False)
        if result.returncode or not output.is_file():
            raise ValueError('Codex 调用失败，请检查 CLI 登录或模型供应商配置、模型名称和推理强度。')
        text = output.read_text().strip()
        if not text:
            raise ValueError('Codex 没有返回文本。')
        return {'text': text[:64000]}


def main():
    try:
        size, = struct.unpack('=I', sys.stdin.buffer.read(4))
        if size > 512 * 1024:
            raise ValueError('Request too large')
        result = respond(json.loads(sys.stdin.buffer.read(size)), sys.argv[1])
    except subprocess.TimeoutExpired:
        result = {'error': 'Codex 在 150 秒内未完成。'}
    except (ValueError, KeyError, TypeError, IndexError, OSError, struct.error) as error:
        result = {'error': str(error)[:400]}
    data = json.dumps(result, ensure_ascii=False).encode()
    sys.stdout.buffer.write(struct.pack('=I', len(data)) + data)
    sys.stdout.buffer.flush()


if __name__ == '__main__':
    main()
