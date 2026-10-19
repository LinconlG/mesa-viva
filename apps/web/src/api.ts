export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(path, { credentials: 'same-origin', ...init, headers });
  const text = await response.text();
  let data: { error?: string };
  try {
    data = text ? JSON.parse(text) as { error?: string } : {};
  } catch {
    throw new ApiError('invalid_response', response.status);
  }
  if (!response.ok) throw new ApiError(data.error ?? 'request_failed', response.status);
  return data as T;
}

const messages: Record<string, string> = {
  admin_required: 'Sessão do mestre expirada. Entre novamente.',
  already_configured: 'A senha administrativa já foi configurada.',
  campaign_limit: 'O limite de duas campanhas ativas foi atingido.',
  campaign_not_found: 'Campanha não encontrada.',
  character_not_found: 'Personagem não encontrado.',
  invalid_campaign_name: 'Use um nome de campanha entre 3 e 80 caracteres.',
  invalid_character_name: 'Use um nome de personagem entre 2 e 60 caracteres.',
  invalid_display_name: 'Use um nome entre 2 e 40 caracteres.',
  invalid_password: 'Senha administrativa incorreta.',
  invite_not_found: 'Este convite não existe ou foi substituído.',
  participant_limit: 'O limite de seis jogadores desta campanha foi atingido.',
  participant_not_found: 'Participante não encontrado.',
  request_not_found: 'Solicitação não encontrada.',
  request_unavailable: 'Esta solicitação não está mais disponível.',
  room_closed: 'A sala está fechada neste momento.',
  too_many_attempts: 'Muitas tentativas de senha. Aguarde alguns minutos e tente novamente.',
  weak_password: 'A senha precisa ter pelo menos 10 caracteres.'
};

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return messages[error.code] ?? 'Não foi possível concluir a operação.';
  if (error instanceof TypeError) return 'Servidor indisponível. Verifique a conexão.';
  return error instanceof Error ? messages[error.message] ?? error.message : 'Não foi possível concluir a operação.';
}
