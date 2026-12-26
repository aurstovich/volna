import { pluralize } from '@shared/format';
import { Icon } from '@renderer/components/icons';
import { cn } from '@renderer/lib/cn';
import { useMobileStore } from './store';

/**
 * Bottom sheet for choosing where the library comes from: the whole phone
 * (MediaStore) or one or more folders picked through the system SAF picker.
 */
export function FoldersSheet() {
  const open = useMobileStore((s) => s.foldersSheetOpen);
  const close = useMobileStore((s) => s.closeFoldersSheet);
  const folders = useMobileStore((s) => s.folders);
  const librarySource = useMobileStore((s) => s.librarySource);
  const audioPermission = useMobileStore((s) => s.audioPermission);
  const scanning = useMobileStore((s) => s.scanning);
  const pickAndAddFolder = useMobileStore((s) => s.pickAndAddFolder);
  const removeFolder = useMobileStore((s) => s.removeFolder);
  const selectLibrarySource = useMobileStore((s) => s.selectLibrarySource);

  if (!open) return null;

  const foldersActive = librarySource === 'folders';

  return (
    <div className="m-sheet-backdrop" onClick={close} data-testid="folders-sheet" role="presentation">
      <div className="m-sheet m-folders-sheet" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-editor-head">
          <div className="m-editor-title">Папки с музыкой</div>
          <div className="m-editor-sub">Откуда «Волна» берёт треки для библиотеки</div>
        </div>

        <div className="m-folder-sources">
          <button
            type="button"
            className={cn('m-folder-source', librarySource === 'device' && 'active')}
            onClick={() => void selectLibrarySource('device')}
            disabled={scanning}
            aria-pressed={librarySource === 'device'}
            data-testid="source-device"
          >
            <span className="m-folder-source-icon">
              <Icon name="library" size={19} />
            </span>
            <span className="m-folder-source-info">
              <span className="m-folder-source-title">Вся память телефона</span>
              <span className="m-folder-source-sub">
                {audioPermission ? 'Все треки из памяти устройства' : 'Потребуется доступ к музыке и аудио'}
              </span>
            </span>
            <span className="m-folder-source-check">
              {librarySource === 'device' && <Icon name="check" size={17} />}
            </span>
          </button>

          <button
            type="button"
            className={cn('m-folder-source', foldersActive && 'active')}
            onClick={() => void selectLibrarySource('folders')}
            disabled={scanning}
            aria-pressed={foldersActive}
            data-testid="source-folders"
          >
            <span className="m-folder-source-icon">
              <Icon name="folder" size={19} />
            </span>
            <span className="m-folder-source-info">
              <span className="m-folder-source-title">Выбранные папки</span>
              <span className="m-folder-source-sub">
                {folders.length > 0
                  ? pluralize(folders.length, [
                      '1 папка подключена',
                      `${folders.length} папки подключены`,
                      `${folders.length} папок подключено`
                    ])
                  : 'Только те папки, которые вы укажете'}
              </span>
            </span>
            <span className="m-folder-source-check">{foldersActive && <Icon name="check" size={17} />}</span>
          </button>
        </div>

        <div className="m-folders-section">
          <div className="m-folders-label">Ваши папки</div>
          {folders.length === 0 ? (
            <div className="m-sheet-empty">
              {foldersActive
                ? 'Папок пока нет. Добавьте папку с музыкой — плеер просканирует её и покажет треки.'
                : 'Можно добавить отдельные папки и слушать только музыку из них.'}
            </div>
          ) : (
            <div className="m-folders-list" data-testid="folders-list">
              {folders.map((folder) => (
                <div className="m-folder-row" key={folder.uri} data-folder-uri={folder.uri}>
                  <span className="m-folder-row-icon">
                    <Icon name="folder" size={18} />
                  </span>
                  <span className="m-folder-row-name" title={folder.name}>
                    {folder.name}
                  </span>
                  <button
                    type="button"
                    className="m-folder-remove"
                    onClick={() => void removeFolder(folder.uri)}
                    disabled={scanning}
                    aria-label={`Убрать папку «${folder.name}»`}
                    data-testid="folder-remove"
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm m-folder-add"
            onClick={() => void pickAndAddFolder()}
            disabled={scanning}
            data-testid="add-folder-button"
          >
            {scanning ? <span className="spinner" /> : <Icon name="plus" size={16} />}
            Добавить папку
          </button>
        </div>

        <div className="m-sheet-sep" />
        <button type="button" className="m-sheet-item" onClick={close} data-testid="folders-close">
          <span className="m-pick-new-icon">
            <Icon name="check" size={18} />
          </span>
          Готово
        </button>
      </div>
    </div>
  );
}
