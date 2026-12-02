import { useEffect, useState } from 'react';
import { Modal } from '../components/Modal';
import { ErrorText, primaryButton, secondaryButton } from '../components/ui';
import { foldersApi, piecesApi } from '../piano/pieces/api';
import { clearLocal, localContent, localPieces } from '../piano/pieces/local';
import { copyOf } from '../piano/pieces/pieceCopy';
import type { PieceFolder } from '../piano/pieces/types';
import { useAuth } from './auth';

// Asked once per visit: "later" waits for the next one.
const LATER = 'piano-guest-import-later';

// Pieces made without an account on this device, offered to the account that
// logs in. Copied with their folders; takes and time played stay behind.
export function GuestImport() {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || sessionStorage.getItem(LATER)) return void setCount(0);
    let stale = false;
    void localContent().then(({ pieces }) => !stale && setCount(pieces.length));
    return () => {
      stale = true;
    };
  }, [user]);

  if (!user || !count) return null;

  const later = () => {
    sessionStorage.setItem(LATER, '1');
    setCount(0);
  };

  const copy = async () => {
    setBusy(true);
    setError('');
    const { pieces, folders } = await localContent();
    // Parents before their children, in their order.
    const ids = new Map<number, number>();
    const place = async (parent: number | null, list: PieceFolder[]) => {
      for (const f of list.filter((x) => x.parent_id === parent)) {
        ids.set(f.id, (await foldersApi.create(f.name, parent === null ? null : ids.get(parent) ?? null)).id);
        await place(f.id, list);
      }
    };
    let failed = 0;
    try {
      await place(null, folders);
      // Oldest first: the list shows the newest on top, as here.
      for (const p of [...pieces].sort((a, b) => a.created_at - b.created_at)) {
        try {
          await piecesApi.paste(copyOf(await localPieces.get(p.id)), p.folder_id == null ? null : ids.get(p.folder_id) ?? null);
          await localPieces.remove(p.id);
        } catch {
          failed++;
        }
      }
      if (!failed) await clearLocal();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    setBusy(false);
    if (failed) setError(`${failed} morceau${failed > 1 ? 'x n’ont' : ' n’a'} pas pu être copié${failed > 1 ? 's' : ''} : ${failed > 1 ? 'ils restent' : 'il reste'} dans ce navigateur.`);
    else setCount(0);
  };

  return (
    <Modal
      title="Morceaux sur cet appareil"
      onClose={later}
      footer={(
        <>
          <button type="button" onClick={later} disabled={busy} className={secondaryButton}>Plus tard</button>
          <button type="button" onClick={() => void copy()} disabled={busy} className={primaryButton}>{busy ? 'Copie…' : 'Copier dans mon compte'}</button>
        </>
      )}
    >
      <p className="text-sm text-neutral-600">
        Tu as {count} morceau{count > 1 ? 'x' : ''} fait{count > 1 ? 's' : ''} sans compte dans ce navigateur. Les copier dans ton compte, avec leurs dossiers ? Ils quitteront ce navigateur ; les prises et le temps joué ne suivent pas.
      </p>
      <ErrorText>{error}</ErrorText>
    </Modal>
  );
}
