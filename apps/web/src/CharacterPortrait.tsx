import { useRef, useState } from 'react';
import type { CharacterSummary } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';

export function CharacterPortrait({ character }: { character: CharacterSummary }) {
  const [portraitId, setPortraitId] = useState(character.portraitAssetId ?? null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  async function upload(file: File) {
    setBusy(true); setMessage('');
    try {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('Use PNG, JPEG, WebP ou GIF.');
      if (file.size > 25 * 1024 * 1024) throw new Error('A imagem deve ter no máximo 25 MB.');
      const bitmap = await createImageBitmap(file);
      const { width, height } = bitmap; bitmap.close();
      if (width > 8192 || height > 8192) throw new Error('A imagem deve ter até 8192 × 8192 pixels.');
      const result = await api<{ character: CharacterSummary }>(`/api/characters/${character.id}/portrait`, { method: 'POST', headers: { 'content-type': file.type, 'x-file-name': encodeURIComponent(file.name), 'x-image-width': String(width), 'x-image-height': String(height) }, body: file });
      setPortraitId(result.character.portraitAssetId ?? null); setMessage('Imagem salva. Novos tokens usarão este retrato por padrão.');
    } catch (error) { setMessage(error instanceof Error && !('code' in error) ? error.message : errorMessage(error)); }
    finally { setBusy(false); if (inputRef.current) inputRef.current.value = ''; }
  }
  async function remove() {
    setBusy(true); setMessage('');
    try {
      await api(`/api/characters/${character.id}/portrait`, { method: 'DELETE' });
      setPortraitId(null); setMessage('Retrato removido da ficha. A imagem continua na biblioteca e nos tokens existentes.');
    } catch (error) { setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <section className="character-portrait">
    {portraitId ? <img src={`/api/characters/${character.id}/portrait?v=${encodeURIComponent(portraitId)}`} alt={`Retrato de ${character.name}`}/> : <span className="portrait-placeholder">{character.name.slice(0, 2).toUpperCase()}</span>}
    <div><strong>Imagem do personagem</strong><p>O retrato é salvo ao enviar e pode ser usado como imagem dos tokens.</p><div className="portrait-actions"><button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? 'Salvando...' : portraitId ? 'Trocar imagem' : 'Enviar imagem'}</button>{portraitId && <button type="button" disabled={busy} onClick={() => void remove()}>Remover retrato</button>}</div>{message && <p role="status">{message}</p>}</div>
    <input ref={inputRef} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }}/>
  </section>;
}
