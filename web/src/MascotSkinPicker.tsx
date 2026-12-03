import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Moon,
  Pencil,
  Search,
  Sun,
  X,
} from "lucide-react";
import { SKINS, SKIN_NAMES, SKIN_SERIES, type BoopFaceSkin } from "boopface";
import type { MascotAppearance, MascotTheme } from "./useMascotAppearance";
import "./mascot-skins.css";

type Props = {
  theme: MascotTheme;
  appearance: MascotAppearance;
};

const pageSize = 12;

function skinOption(id: BoopFaceSkin) {
  return { id, ...SKINS[id] };
}

const catalog = [
  { id: null, title: "原版", titleEn: "Original", series: "" },
  ...SKIN_NAMES.map(skinOption),
];
// Curated gallery order from https://boopface.com/demo/skin-catalog-data.js
const featuredIds: BoopFaceSkin[] = [
  "101",
  "102",
  "201",
  "206",
  "302",
  "310",
  "403",
  "504",
  "510",
  "705",
  "611",
  "711",
  "805",
  "906",
  "914",
  "926",
  "1008",
  "1102",
  "1207",
  "1303",
  "1401",
  "1402",
  "1409",
  "1503",
];
const featured = featuredIds.map(skinOption);

function skinTitle(skin: BoopFaceSkin | null) {
  return skin ? SKINS[skin].title : "原版";
}

function pageOf(skin: BoopFaceSkin | null) {
  return Math.floor(catalog.findIndex(({ id }) => id === skin) / pageSize);
}

function Preview({ skin, size }: { skin: BoopFaceSkin | null; size: number }) {
  return (
    <boop-face
      skin={skin ?? undefined}
      size={String(size)}
      color="#08090b"
      motion="reduce"
      wake-on="manual"
      aria-hidden="true"
    />
  );
}

function Gallery({
  theme,
  appearance,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const [target, setTarget] = useState(theme);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const value = appearance.skins[target];
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState("");
  const [page, setPage] = useState(() => pageOf(value));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const term = query.trim().toLowerCase();
  const collection =
    series === "featured"
      ? featured
      : catalog.filter((skin) => !series || skin.series === series);
  const results = collection.filter(
    (skin) =>
      skin.title.toLowerCase().includes(term) ||
      skin.titleEn.toLowerCase().includes(term) ||
      (skin.id !== null && ("#" + skin.id).includes(term)),
  );
  const pageCount = Math.ceil(results.length / pageSize);

  function finishRename(save: boolean) {
    if (save && nameDraft !== null) appearance.rename(nameDraft);
    setNameDraft(null);
    requestAnimationFrame(() => renameButton.current?.focus());
  }

  return (
    <dialog
      ref={dialog}
      className="skin-gallery"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (nameDraft === null) return;
        event.preventDefault();
        // The input handles Escape itself so the IME can cancel composition.
        if (document.activeElement !== nameInput.current) finishRename(false);
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <div className="skin-gallery-content">
        <header className="skin-gallery-header">
          <h2 id={titleId} hidden={nameDraft !== null}>
            {appearance.name}的皮肤
          </h2>
          {nameDraft === null ? (
            <button
              ref={renameButton}
              className="icon-button"
              type="button"
              aria-label="修改名字"
              title="修改名字"
              onClick={() => setNameDraft(appearance.name)}
            >
              <Pencil size={14} />
            </button>
          ) : (
            <div className="skin-gallery-rename">
              <input
                ref={nameInput}
                autoFocus
                aria-label="名字"
                value={nameDraft}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229)
                    return;
                  if (event.key === "Enter" || event.key === "Escape") {
                    event.preventDefault();
                    finishRename(event.key === "Enter");
                  }
                }}
              />
              <button
                type="button"
                className="button primary small"
                aria-label="保存名字"
                onClick={() => finishRename(true)}
              >
                保存
              </button>
              <button
                type="button"
                className="button secondary small"
                aria-label="取消改名"
                onClick={() => finishRename(false)}
              >
                取消
              </button>
            </div>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="关闭皮肤图库"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <div className="skin-gallery-target">
          <div
            className="theme-toggle-group"
            role="group"
            aria-label="设置哪种主题的皮肤"
          >
            {(["light", "dark"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className="skin-gallery-mode"
                aria-pressed={target === mode}
                onClick={() => {
                  setTarget(mode);
                  if (!term && !series) setPage(pageOf(appearance.skins[mode]));
                }}
              >
                {mode === "light" ? <Sun size={14} /> : <Moon size={14} />}
                {mode === "light" ? "浅色" : "深色"}
              </button>
            ))}
          </div>
          <span aria-live="polite">已选 {skinTitle(value)}</span>
        </div>
        <div className="skin-gallery-filters">
          <label className="skin-gallery-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="搜索皮肤名称或编号"
              placeholder="搜索名称或 #编号"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <select
            aria-label="皮肤系列"
            value={series}
            onChange={(event) => {
              setSeries(event.target.value);
              setPage(0);
            }}
          >
            <option value="">全部系列</option>
            <option value="featured">官方精选</option>
            {SKIN_SERIES.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </div>
        <div className="skin-gallery-grid" data-preview-theme={target}>
          {results.slice(page * pageSize, (page + 1) * pageSize).map((skin) => (
            <button
              key={skin.id ?? "original"}
              type="button"
              className="skin-gallery-card"
              aria-pressed={skin.id === value}
              onClick={() => appearance.selectSkin(target, skin.id)}
            >
              <span className="skin-gallery-stage">
                <Preview skin={skin.id} size={46} />
              </span>
              <span>{skin.title}</span>
              {skin.id && <small>#{skin.id}</small>}
              {skin.id === value && (
                <Check
                  className="skin-gallery-check"
                  size={14}
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
          {results.length === 0 && (
            <p className="skin-gallery-empty" role="status">
              没有匹配的皮肤
              {series && term && (
                <button
                  type="button"
                  className="skin-gallery-search-all"
                  onClick={() => {
                    setSeries("");
                    setPage(0);
                  }}
                >
                  在全部皮肤中搜索
                </button>
              )}
            </p>
          )}
        </div>
        {pageCount > 0 && (
          <footer className="skin-gallery-pager">
            <span role="status">
              {!series && !term
                ? `${SKIN_NAMES.length} 款皮肤 + 原版`
                : `共 ${results.length} 款`}
            </span>
            <button
              type="button"
              className="icon-button"
              disabled={page === 0}
              aria-label="上一页皮肤"
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <span aria-live="polite">
              {page + 1} / {pageCount}
            </span>
            <button
              type="button"
              className="icon-button"
              disabled={page + 1 === pageCount}
              aria-label="下一页皮肤"
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </footer>
        )}
      </div>
    </dialog>
  );
}

export default function MascotSkinPicker({ theme, appearance }: Props) {
  const [open, setOpen] = useState(false);
  const value = appearance.skins[theme];
  return (
    <div className="settings-row skin-setting">
      <div className="skin-setting-summary">
        <Preview skin={value} size={44} />
        <div>
          <strong>{appearance.name}</strong>
          <small>
            {theme === "dark" ? "深色模式" : "浅色模式"} · {skinTitle(value)}
          </small>
        </div>
      </div>
      <button
        type="button"
        className="skin-setting-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        名字与皮肤
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {open && (
        <Gallery
          theme={theme}
          appearance={appearance}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
