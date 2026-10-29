import { accessSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomBytes, X509Certificate } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env.lan');
const yamlPath = join(root, 'infra/livekit/lan.yaml');
const dataPath = join(root, 'data');
const args = process.argv.slice(2);
const command = args.shift();
const compose = ['compose', '-p', 'mesa-viva-lan', '--env-file', '.env.lan', '-f', 'compose.lan.yaml'];
const marker = '# Mesa Viva LAN configuration';
const privateIP = ip => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) && ip.split('.').length === 4 && ip.split('.').every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
const assignedIPs = () => Object.values(networkInterfaces()).flat().filter(item => item && item.family === 'IPv4' && !item.internal && privateIP(item.address)).map(item => item.address);

function fail(message) { throw new Error(message); }
function regular(path) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) fail('Configuração não é um arquivo regular. Nada foi sobrescrito.');
  if (info.uid !== process.getuid() || (info.mode & 0o077)) fail('Arquivos privados devem pertencer ao usuário atual e usar permissão 600.');
}
function configured() {
  if (!existsSync(envPath) || !existsSync(yamlPath)) fail('Execute npm run lan:configure -- --ip IP_DESTE_PC primeiro.');
  regular(envPath); regular(yamlPath);
  const text = readFileSync(envPath, 'utf8');
  const yaml = readFileSync(yamlPath, 'utf8');
  if (!text.startsWith(marker) || !yaml.startsWith(marker)) fail('Configuração não gerada por este assistente LAN; revise manualmente.');
  const values = Object.fromEntries(text.split('\n').filter(line => /^[A-Z_]+=/.test(line)).map(line => { const position = line.indexOf('='); return [line.slice(0, position), line.slice(position + 1)]; }));
  if (!privateIP(values.LAN_IP ?? '') || !/^[a-f0-9]{32}$/.test(values.LIVEKIT_API_KEY ?? '') || !/^[a-f0-9]{64}$/.test(values.LIVEKIT_API_SECRET ?? '')) fail('Configuração LAN inválida. Credenciais não foram exibidas.');
  if (values.LAN_UID !== String(process.getuid()) || values.LAN_GID !== String(process.getgid())) fail('UID/GID diferentes do usuário atual. Revise a configuração antes de continuar.');
  if (!yaml.includes(`  node_ip: ${values.LAN_IP}\n`) || !yaml.includes(`      - ${values.LAN_IP}/32\n`) || !yaml.includes(`  ${values.LIVEKIT_API_KEY}: ${values.LIVEKIT_API_SECRET}\n`)) fail('Os arquivos de configuração LAN não correspondem. Nada foi sobrescrito.');
  return { values, text, yaml };
}
function docker(...options) {
  const environment = { ...process.env };
  for (const name of ['LAN_IP', 'LAN_UID', 'LAN_GID', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'COMPOSE_PROFILES']) delete environment[name];
  const result = spawnSync('docker', [...compose, ...options], { cwd: root, stdio: 'inherit', shell: false, env: environment });
  if (result.error || result.status !== 0) fail('Docker Compose não concluiu. Confira Docker Engine/permissões e a mensagem acima.');
}
function listener(port) {
  return new Promise(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port });
    let done = false;
    const finish = value => { if (!done) { done = true; socket.destroy(); resolve(value); } };
    socket.setTimeout(800);
    socket.once('connect', () => finish(true)); socket.once('error', () => finish(false)); socket.once('timeout', () => finish(false));
  });
}
function configure() {
  const update = args.includes('--update-ip');
  const index = args.indexOf('--ip');
  const ip = index >= 0 ? args[index + 1] : '';
  const expected = update ? ['--ip', ip, '--update-ip'] : ['--ip', ip];
  if (!ip || args.length !== expected.length || args.some(item => !expected.includes(item)) || !privateIP(ip) || !assignedIPs().includes(ip)) fail(`Informe um IPv4 privado atribuído a este PC: npm run lan:configure -- --ip IP. Disponíveis: ${assignedIPs().join(', ') || 'nenhum'}`);
  if (existsSync(envPath) || existsSync(yamlPath)) {
    const current = configured();
    if (current.values.LAN_IP === ip) { console.log('Configuração LAN já existe; credenciais preservadas.'); return; }
    if (!update) fail('Já existe outro IP configurado. Pare o modo LAN e use --update-ip para alterar somente o IP, preservando credenciais.');
    const nextEnv = current.text.replace(`LAN_IP=${current.values.LAN_IP}\n`, `LAN_IP=${ip}\n`);
    const nextYaml = current.yaml.replace(`  node_ip: ${current.values.LAN_IP}\n`, `  node_ip: ${ip}\n`).replace(`      - ${current.values.LAN_IP}/32\n`, `      - ${ip}/32\n`);
    writeFileSync(envPath, nextEnv, { mode: 0o600 });
    try { writeFileSync(yamlPath, nextYaml, { mode: 0o600 }); }
    catch (error) { writeFileSync(envPath, current.text, { mode: 0o600 }); throw error; }
    console.log(`IP atualizado para ${ip}; credenciais e certificados existentes preservados. Reinicie o modo LAN.`);
    return;
  }
  if (!existsSync(dataPath)) mkdirSync(dataPath, { mode: 0o700 });
  if (!lstatSync(dataPath).isDirectory() || lstatSync(dataPath).isSymbolicLink()) fail('data precisa ser um diretório real deste projeto.');
  accessSync(dataPath, constants.R_OK | constants.W_OK);
  const key = randomBytes(16).toString('hex');
  const secret = randomBytes(32).toString('hex');
  const text = `${marker}\nLAN_IP=${ip}\nLAN_UID=${process.getuid()}\nLAN_GID=${process.getgid()}\nLIVEKIT_API_KEY=${key}\nLIVEKIT_API_SECRET=${secret}\n`;
  const yaml = `${marker}\nport: 17880\nbind_addresses: [127.0.0.1]\nrtc:\n  node_ip: ${ip}\n  use_external_ip: false\n  enable_loopback_candidate: false\n  ips:\n    includes:\n      - ${ip}/32\n  tcp_port: 0\n  udp_port: 17882\nkeys:\n  ${key}: ${secret}\nlogging:\n  level: warn\nroom:\n  empty_timeout: 60\n  departure_timeout: 20\n`;
  writeFileSync(envPath, text, { flag: 'wx', mode: 0o600 });
  try { writeFileSync(yamlPath, yaml, { flag: 'wx', mode: 0o600 }); }
  catch (error) { unlinkSync(envPath); throw error; }
  console.log(`Configuração LAN criada para https://${ip}:8443. Credenciais privadas geradas, sem alterar .env, banco ou LiveKit nativo.`);
}
async function up() {
  const { values } = configured();
  if (!assignedIPs().includes(values.LAN_IP)) fail('O IP LAN não está mais atribuído a este PC. Pare a implantação e atualize --ip com --update-ip.');
  // Defensive check for the usual native app port; custom ports must be stopped manually.
  const nativePort = Number(process.env.PORT || 3000);
  if (Number.isInteger(nativePort) && nativePort !== 3100 && await listener(nativePort)) fail(`Pare npm start (ou o serviço na porta ${nativePort}) antes de usar o mesmo banco no modo LAN.`);
  accessSync(dataPath, constants.R_OK | constants.W_OK);
  const database = join(dataPath, 'mesa-viva.sqlite');
  if (existsSync(database)) accessSync(database, constants.R_OK | constants.W_OK);
  docker('up', '-d', '--build', 'app', 'voice');
  let status;
  for (let index = 0; index < 30; index++) {
    try {
      const response = await fetch('http://127.0.0.1:3100/api/admin/status', { signal: AbortSignal.timeout(1500) });
      if (response.ok) { status = await response.json(); break; }
    } catch { /* readiness only, not a call/media test */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!status) fail('Aplicação não ficou pronta. Confira os logs do serviço app. O proxy LAN não foi iniciado por este comando.');
  if (status.configured !== true) {
    console.log('Primeira instalação: cadastre a senha do mestre em http://localhost:3100 antes de expor o proxy. Depois execute npm run lan:up novamente.');
    return;
  }
  docker('up', '-d', 'proxy');
  console.log(`LAN iniciada: https://${values.LAN_IP}:8443. Exporte e instale a CA local antes de usar voz: npm run lan:certificate. Nenhuma regra de firewall foi alterada.`);
}
function certificate() {
  configured();
  const target = join(root, 'lan-root.crt');
  if (existsSync(target)) fail('lan-root.crt já existe. Preserve-o ou renomeie-o antes de exportar novamente. Nunca foi sobrescrito.');
  const temporary = mkdtempSync(join(root, '.lan-cert-'));
  const source = join(temporary, 'root.crt');
  try {
    docker('cp', 'proxy:/data/caddy/pki/authorities/local/root.crt', source);
    const cert = new X509Certificate(readFileSync(source));
    if (!cert.ca) fail('O arquivo obtido não é uma autoridade certificadora.');
    copyFileSync(source, target, constants.COPYFILE_EXCL);
    console.log(`CA pública exportada em lan-root.crt. Confira o SHA-256 no aparelho de destino antes de confiar:\n${cert.fingerprint256}\nNenhuma chave privada foi exportada ou certificado instalado automaticamente.`);
  } finally {
    if (existsSync(source)) unlinkSync(source);
    rmdirSync(temporary);
  }
}

try {
  if (process.platform !== 'linux' || !process.getuid || process.getuid() === 0) fail('Este modo exige Linux e usuário não root com acesso ao Docker Engine.');
  if (command === 'configure') configure();
  else if (args.length) fail('Opções inesperadas. Consulte docs/rede-local.md.');
  else if (command === 'up') await up();
  else if (command === 'down') { configured(); docker('down'); console.log('LAN parada; banco e volumes de certificados preservados.'); }
  else if (command === 'certificate') certificate();
  else if (command === 'status') { configured(); docker('ps'); }
  else fail('Use npm run lan:configure, lan:up, lan:down, lan:status ou lan:certificate.');
} catch (error) {
  // Do not print arbitrary SDK/Docker exception objects or private config contents.
  console.error(error instanceof Error && !('code' in error) ? error.message : 'Não foi possível acessar/criar os arquivos LAN. Confira proprietário, permissões e configuração; nada foi iniciado automaticamente.');
  process.exitCode = 1;
}
