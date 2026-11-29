#!/usr/bin/env python3
"""Publish a committed Mesa Viva version over SSH (Python 3.9+, stdlib only)."""

import argparse
import datetime
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import uuid


ROOT = Path(__file__).resolve().parent.parent
SOURCE_PATHS = [
    "Dockerfile", ".dockerignore", "package.json", "package-lock.json",
    "tsconfig.base.json", "apps", "packages",
]


class DeployError(Exception):
    pass


def git(*args):
    result = subprocess.run(
        ["git", *args], cwd=ROOT, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, encoding="utf-8", errors="replace", check=False,
    )
    if result.returncode:
        raise DeployError("Git nao concluiu. Confira o repositorio e a instalacao do Git.")
    return result.stdout.strip()


def main():
    parser = argparse.ArgumentParser(
        description="Atualiza Mesa Viva por SSH. Linux e Windows; Python 3.9+, Git e OpenSSH.",
        epilog="Sem --key, solicita o caminho da chave. Deploy publica HEAD e exige Git limpo.",
    )
    parser.add_argument("--host", default="ubuntu@163.176.162.140", help="Destino SSH (padrao: %(default)s)")
    parser.add_argument("--path", default="mesa-viva", help="Pasta na VM (padrao: ~/mesa-viva)")
    parser.add_argument("--port", type=int, default=22, help="Porta SSH (padrao: 22)")
    parser.add_argument("--key", help="Caminho da chave privada .key no PC")
    parser.add_argument("--status", action="store_true", help="Consulta a versao em producao, sem atualizar")
    options = parser.parse_args()
    if sys.version_info < (3, 9):
        raise DeployError("Instale Python 3.9 ou superior.")
    if not re.fullmatch(r"[a-zA-Z0-9_][a-zA-Z0-9_.@:-]*", options.host):
        raise DeployError("Destino SSH invalido.")
    if not 1 <= options.port <= 65535:
        raise DeployError("A porta SSH deve estar entre 1 e 65535.")
    if not options.path or any(char in options.path for char in "\r\n\0"):
        raise DeployError("Pasta remota invalida.")
    for executable in (["ssh"] if options.status else ["git", "ssh"]):
        if not shutil.which(executable):
            raise DeployError(f"Programa nao encontrado: {executable}. Instale-o e reabra o terminal.")

    now = datetime.datetime.now(datetime.timezone.utc)
    created = now.isoformat(timespec="seconds").replace("+00:00", "Z")
    run_id = now.strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
    commit, version, tag = "", "", ""
    if not options.status:
        if git("status", "--porcelain", "--untracked-files=normal"):
            raise DeployError("Ha alteracoes locais sem commit. Revise e faca commit antes de publicar; o deploy usa exatamente HEAD.")
        commit = git("rev-parse", "HEAD")
        version = json.loads(git("show", "HEAD:package.json"))["version"]
        if not isinstance(version, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}", version):
            raise DeployError("Versao invalida em package.json.")
        tag = f"v{version}-{run_id}-{commit[:12]}"
        paths = git("ls-tree", "-r", "--name-only", "HEAD", "--", *SOURCE_PATHS).splitlines()
        if any(re.search(r"(^|/)\.env($|\.)|\.(key|pem|sqlite|sqlite-wal|sqlite-shm)$", path) for path in paths):
            raise DeployError("Arquivo privado rastreado pelo Git no contexto de build. Retire-o do commit antes de publicar.")

    entered = options.key
    if not entered:
        if not sys.stdin.isatty():
            raise DeployError("Use --key CAMINHO.key quando nao houver terminal interativo.")
        entered = input("Caminho da chave SSH (.key): ")
    entered = entered.strip()
    if len(entered) >= 2 and entered[0] == entered[-1] and entered[0] in "\"'":
        entered = entered[1:-1]
    key = Path(os.path.expandvars(entered)).expanduser().resolve()
    if not entered or not key.is_file():
        raise DeployError("Chave SSH nao encontrada nesse caminho.")

    script = (ROOT / "scripts" / "deploy-remote.sh").read_text(encoding="utf-8")
    command = " ".join(shlex.quote(value) for value in [
        "bash", "-c", script, "mesa-viva-deploy", "status" if options.status else "deploy",
        options.path, tag, commit, version, created,
    ])
    ssh = [
        "ssh", "-T", "-p", str(options.port), "-i", str(key),
        "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes",
        "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15",
        "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=4",
        options.host, command,
    ]
    log_dir = ROOT / ".deploy" / "logs"
    log_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
    log_path = log_dir / f"{run_id}.log"
    archive, remote = None, None
    print(f"Destino: {options.host}:{options.path}")
    print("Consultando a versao..." if options.status else f"Publicando: {tag}")
    print(f"Log local: {log_path}", flush=True)
    try:
        if not options.status:
            archive = subprocess.Popen(
                ["git", "archive", "--format=tar", commit, *SOURCE_PATHS], cwd=ROOT,
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            )
        with os.fdopen(os.open(log_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as log:
            remote = subprocess.Popen(
                ssh, cwd=ROOT, stdin=archive.stdout if archive else subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                encoding="utf-8", errors="replace",
            )
            if archive:
                archive.stdout.close()
            for line in remote.stdout:
                print(line, end="", flush=True)
                log.write(line)
                log.flush()
            code = remote.wait()
            archive_code = archive.wait() if archive else 0
        if code == 255:
            raise DeployError("Falha SSH: confira rede, IP, porta, chave, permissoes e ssh-agent (chaves com senha). Se a conexao caiu durante a troca, consulte a VM antes de repetir.")
        if code or archive_code:
            raise DeployError(f"Operacao nao concluida (SSH={code}, envio={archive_code}). Consulte a etapa indicada acima e o log: {log_path}")
        print("Consulta concluida." if options.status else "Deploy concluido com sucesso.")
    except KeyboardInterrupt:
        raise DeployError("Operacao interrompida. A VM pode ainda estar trabalhando ou recuperando a versao anterior; confira o estado remoto antes de repetir.") from None
    finally:
        for process in (remote, archive):
            if process and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


if __name__ == "__main__":
    try:
        main()
    except (DeployError, OSError, ValueError, KeyError, EOFError) as error:
        print(f"ERRO: {error}", file=sys.stderr)
        sys.exit(1)
    except KeyboardInterrupt:
        print("ERRO: Operacao cancelada pelo usuario.", file=sys.stderr)
        sys.exit(130)
    except Exception as error:
        print(f"ERRO inesperado ({type(error).__name__}): {error}", file=sys.stderr)
        sys.exit(1)
