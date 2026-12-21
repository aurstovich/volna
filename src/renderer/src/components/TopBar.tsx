import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../store';
import { Icon } from './icons';

export function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const wasOnSearchRef = useRef(false);

  const onSearchPage = location.pathname === '/search';
  const urlQuery = useMemo(() => new URLSearchParams(location.search).get('q') ?? '', [location.search]);
  const [value, setValue] = useState(onSearchPage ? urlQuery : '');

  const scan = useAppStore((s) => s.scan);
  const rescan = useAppStore((s) => s.rescan);

  useEffect(() => {
    setValue(onSearchPage ? urlQuery : '');
  }, [onSearchPage, urlQuery]);

  useEffect(() => {
    if (onSearchPage && !wasOnSearchRef.current) {
      const active = document.activeElement;
      if (!active || active === document.body) {
        window.setTimeout(() => inputRef.current?.focus(), 30);
      }
    }
    wasOnSearchRef.current = onSearchPage;
  }, [onSearchPage]);

  const handleChange = (next: string) => {
    setValue(next);
    if (onSearchPage) {
      const params = new URLSearchParams(location.search);
      if (next) params.set('q', next);
      else params.delete('q');
      const search = params.toString();
      navigate({ pathname: '/search', search: search ? `?${search}` : '' }, { replace: true });
    } else {
      const params = new URLSearchParams();
      if (next) params.set('q', next);
      const search = params.toString();
      navigate(`/search${search ? `?${search}` : ''}`);
    }
  };

  const clearSearch = () => {
    setValue('');
    if (onSearchPage) {
      navigate('/search', { replace: true });
    }
    inputRef.current?.focus();
  };

  let scanLabel = '';
  if (scan.active) {
    if (scan.phase === 'reading' && scan.total > 0) scanLabel = `Обновляем библиотеку · ${scan.current}/${scan.total}`;
    else if (scan.phase === 'discovering') scanLabel = 'Проверяем папки…';
    else scanLabel = 'Обновляем библиотеку…';
  }

  return (
    <header className="topbar">
      <button
        type="button"
        className="history-btn"
        onClick={() => navigate(-1)}
        aria-label="Назад"
        title="Назад"
      >
        <Icon name="arrow-left" size={19} />
      </button>
      <button
        type="button"
        className="history-btn"
        onClick={() => navigate(1)}
        aria-label="Вперёд"
        title="Вперёд"
      >
        <Icon name="arrow-right" size={19} />
      </button>

      <label className="search-box">
        <Icon name="search" size={18} />
        <input
          ref={inputRef}
          id="global-search"
          className="search-input"
          type="text"
          value={value}
          onChange={(event) => handleChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              inputRef.current?.blur();
            }
          }}
          placeholder="Что хотите послушать?"
          autoComplete="off"
          spellCheck={false}
          aria-label="Поиск по музыке"
        />
        {value ? (
          <button
            type="button"
            className="search-clear"
            onClick={(event) => {
              event.preventDefault();
              clearSearch();
            }}
            aria-label="Очистить поиск"
            title="Очистить"
          >
            <Icon name="x" size={14} />
          </button>
        ) : (
          <span className="search-shortcut">Ctrl K</span>
        )}
      </label>

      <div className="topbar-right">
        {scan.active && scanLabel && (
          <div className="scan-pill" role="status" aria-live="polite">
            <span className="spinner" />
            <span>{scanLabel}</span>
          </div>
        )}
        {!scan.active && scan.phase === 'error' && (
          <button
            type="button"
            className="scan-pill"
            style={{ borderColor: 'rgba(255,123,123,.25)', background: 'rgba(255,123,123,.08)', color: '#ffb0b0' }}
            onClick={() => void rescan(false)}
            title={scan.error ?? 'Ошибка обновления библиотеки'}
          >
            <Icon name="refresh" size={14} />
            <span>Ошибка обновления · Повторить</span>
          </button>
        )}
      </div>
    </header>
  );
}
