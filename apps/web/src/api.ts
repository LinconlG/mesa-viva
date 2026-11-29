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
  invalid_sound: 'Confira a categoria e os controles do áudio.',
  sound_file_invalid: 'O arquivo está vazio ou ultrapassa o limite de 25 MB.',
  sound_name_invalid: 'O nome do áudio deve ter entre 1 e 100 caracteres.',
  sound_duration_invalid: 'Não foi possível confirmar a duração, ou o áudio ultrapassa duas horas.',
  sound_format_invalid: 'O conteúdo não é um MP3, M4A/AAC, OGG ou WAV reconhecido, independentemente da extensão do arquivo.',
  sound_access_denied: 'Você não tem permissão para acessar ou controlar este áudio.',
  sound_not_found: 'Áudio não encontrado ou não liberado para você.',
  sound_limit: 'Limite de 200 áudios ou 500 MB nesta campanha.',
  sound_conflict: 'O áudio mudou em outra tela. Estado atualizado; confira antes de tentar novamente.',
  sound_command_conflict: 'Este comando já foi usado com outro conteúdo.',
  sound_ambient_limit: 'Limite de 12 ambientes simultâneos. Pare um antes de iniciar outro.',
  sound_effect_limit: 'Muitos efeitos curtos em andamento. Aguarde ou pare tudo antes de disparar mais.',
  sound_playlist_invalid: 'Revise a playlist: nome, até 200 músicas e transição entre 0 e 15 segundos.',
  sound_playlist_conflict: 'A playlist mudou em outra tela. Recarregue a playlist salva antes de substituir alterações.',
  sound_playlist_limit: 'Limite de 100 playlists por campanha ou 200 músicas por fila/playlist.',
  sound_asset_conflict: 'Este áudio mudou em outra tela. Recarregue os ajustes salvos antes de continuar.',
  sound_metadata_invalid: 'Revise o nome (1 a 100 caracteres), a categoria e as etiquetas (até 20, com até 40 caracteres cada).',
  sound_asset_in_use: 'Este áudio está em reprodução, na fila ou em uma playlist não arquivada. Pare/retire essas referências antes de arquivar ou mudar a categoria.',
  sound_scene_conflict: 'A associação da cena mudou em outra tela. Recarregue a configuração salva.',
  invalid_chat_request: 'Digite uma mensagem entre 1 e 4000 caracteres e escolha um destino válido.',
  chat_recipient_invalid: 'Escolha um jogador com acesso a esta campanha.',
  chat_cursor_invalid: 'Estas mensagens não estão mais disponíveis. Atualize o chat.',
  chat_rate_limit: 'Aguarde: limite de 10 mensagens a cada 10 segundos.',
  chat_command_conflict: 'Este envio já foi usado com outro conteúdo. Atualize o chat.',
  chat_session_changed: 'A sessão mudou. O chat anterior foi encerrado; revise o texto antes de enviar novamente.',
  chat_session_limit: 'Esta sessão atingiu o limite de 5000 mensagens.',
  admin_required: 'Sessão do mestre expirada. Entre novamente.',
  already_configured: 'A senha administrativa já foi configurada.',
  campaign_limit: 'O limite de duas campanhas ativas foi atingido.',
  campaign_not_found: 'Campanha não encontrada.',
  campaign_delete_confirmation_mismatch: 'O nome informado não corresponde ao nome atual da campanha. Reabra a confirmação e confira o nome.',
  character_not_found: 'Personagem não encontrado.',
  npc_template_not_found: 'Modelo de NPC não encontrado nesta campanha.',
  invalid_npc_count: 'Escolha uma quantidade entre 1 e 20 NPCs.',
  invalid_character_kind: 'Escolha personagem, familiar ou invocação.',
  invalid_companion_parent: 'Escolha um personagem principal da mesma campanha.',
  invalid_obstacle: 'Desenhe um segmento válido dentro do mapa.',
  invalid_vision_range: 'Informe um alcance maior que zero e de até 1000 metros.',
  invalid_lighting: 'Revise a fonte: nome, posição e alcances entre 0 e 1000 m. O alcance total deve ser maior que zero e não menor que o de luz plena.',
  light_not_found: 'Fonte de luz não encontrada.',
  light_limit: 'A cena já tem 30 fontes de luz.',
  observer_not_allowed: 'Este token não está autorizado a fornecer sua visão.',
  invalid_fog_region: 'Marque os cantos opostos de uma área retangular dentro do mapa.',
  fog_region_not_found: 'Região de névoa não encontrada.',
  fog_region_limit: 'O limite de 500 regiões foi atingido. Remova regiões antigas para continuar.',
  obstacle_not_found: 'Obstáculo não encontrado.',
  obstacle_limit: 'A cena já possui o limite de 1000 segmentos.',
  movement_blocked: 'O caminho está bloqueado por uma parede, porta fechada ou janela fechada. Mova por trechos para contornar o obstáculo.',
  character_access_denied: 'Você não tem permissão para editar esta ficha.',
  invalid_campaign_name: 'Use um nome de campanha entre 3 e 80 caracteres.',
  invalid_character_name: 'Use um nome de personagem entre 2 e 60 caracteres.',
  invalid_display_name: 'Use um nome entre 2 e 40 caracteres.',
  invalid_grid_kind: 'Escolha um tipo de grid válido.',
  invalid_scene_name: 'Use um nome de cena entre 2 e 80 caracteres.',
  invalid_scene_scale: 'Revise o tamanho do grid e a escala em metros.',
  invalid_scene_image: 'Use uma imagem PNG, JPEG, WebP ou GIF.',
  invalid_asset_image: 'Use uma imagem PNG, JPEG, WebP ou GIF.',
  invalid_asset_category: 'Escolha uma categoria de imagem válida.',
  invalid_asset_dimensions: 'Não foi possível ler as dimensões desta imagem.',
  invalid_asset_name: 'Informe um nome entre 2 e 80 caracteres.',
  asset_too_large: 'A imagem deve ter no máximo 25 MB.',
  asset_not_found: 'A imagem não foi encontrada ou não está disponível nesta campanha.',
  invalid_token_name: 'Use um nome de token entre 2 e 80 caracteres.',
  invalid_token_size: 'Revise ocupação, tamanho visual e rotação do token.',
  invalid_token_position: 'Não foi possível posicionar o token.',
  token_not_found: 'Token não encontrado.',
  token_control_denied: 'Este token não está atribuído a você.',
  token_locked: 'Desbloqueie o token antes de alterá-lo ou movê-lo.',
  character_token_exists: 'Este personagem já tem um token nesta cena.',
  movement_unavailable: 'A movimentação só fica disponível na cena ativa com a sala aberta.',
  invalid_password: 'Senha administrativa incorreta.',
  invite_not_found: 'Este convite não existe ou foi substituído.',
  participant_limit: 'O limite de seis jogadores desta campanha foi atingido.',
  participant_not_found: 'Participante não encontrado.',
  request_not_found: 'Solicitação não encontrada.',
  request_unavailable: 'Esta solicitação não está mais disponível.',
  room_closed: 'A sala está fechada neste momento.',
  scene_not_found: 'Cena não encontrada.',
  active_scene_delete_denied: 'Ative outra cena antes de excluir a cena que está em exibição.',
  scene_image_not_found: 'Esta cena ainda não possui uma imagem.',
  scene_image_too_large: 'A imagem deve ter no máximo 25 MB.',
  scene_layer_locked: 'Desbloqueie esta camada para alterar seu conteúdo.',
  session_required: 'Sua sessão de jogador expirou.',
  too_many_attempts: 'Muitas tentativas de senha. Aguarde alguns minutos e tente novamente.',
  invalid_dice_expression: 'Use até 100 dados d4, d6, d8, d10, d12, d20 ou d100, com + e −. Vantagem exige um único d20 positivo.',
  invalid_combat_command: 'Não foi possível aplicar esta ação ao encontro. Confira participantes, rodada e pausa.',
  combat_entry_not_found: 'Este token não está mais no encontro.',
  combat_conflict: 'O encontro mudou em outra janela. O estado foi atualizado; confira antes de tentar novamente.',
  vitals_conflict: 'PV ou estado mudaram em outra janela, ou o último ajuste já não pode ser desfeito. Confira o estado atualizado.',
  sheet_slots_conflict: 'Os espaços de magia mudaram. Use Atualizar PV e espaços antes de salvar; suas outras edições serão preservadas.',
  sheet_hp_conflict: 'Os PV mudaram enquanto a ficha estava aberta. Clique em Atualizar PV antes de salvar; os demais campos foram preservados.',
  combat_inactive_scene: 'Ative esta cena para controlar o encontro.',
  invalid_movement_command: 'Caminho inválido ou longo demais. Solte o token e mova por trechos.',
  movement_conflict: 'A posição foi alterada por outro comando. Aguarde a atualização e arraste novamente.',
  movement_paused: 'A movimentação foi pausada pelo mestre.',
  movement_out_of_turn: 'Este token só pode se mover no próprio turno.',
  movement_budget_exceeded: 'Este caminho excede o movimento restante. Arraste para mais perto ou peça um ajuste ao mestre.',
  invalid_dice_request: 'Revise a fórmula e o modo de rolagem.',
  sheet_roll_unavailable: 'Confira preparação, atributo de conjuração, dados e espaços de magia disponíveis. Salve a ficha e selecione novamente.',
  dice_rate_limit: 'Limite de 10 rolagens em 10 segundos. Aguarde um pouco.',
  dice_command_conflict: 'Este comando já foi usado com outra fórmula. Volte à edição para criar uma nova rolagem.',
  weak_password: 'A senha precisa ter pelo menos 10 caracteres.'
};

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return messages[error.code] ?? 'Não foi possível concluir a operação.';
  if (error instanceof TypeError) return 'Servidor indisponível. Verifique a conexão.';
  return error instanceof Error ? messages[error.message] ?? error.message : 'Não foi possível concluir a operação.';
}
