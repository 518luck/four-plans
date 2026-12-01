import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { SKINS, SKIN_NAMES, SKIN_SERIES, type BoopFaceSkin } from "boopface";
import "./mascot-skins.css";

type Props = {
  theme: "light" | "dark";
  value: BoopFaceSkin | null;
  onChange: (skin: BoopFaceSkin | null) => void;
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

function Preview({ skin, size }: { skin: Props["value"]; size: number }) {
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
  value,
  onChange,
  onClose,
}: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState("");
  const [page, setPage] = useState(() =>
    Math.floor(catalog.findIndex(({ id }) => id === value) / pageSize),
  );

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

  return (
    <dialog
      ref={dialog}
      className="skin-gallery"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <div className="skin-gallery-content">
        <header className="skin-gallery-header">
          <div>
            <h2 id={titleId}>玩偶皮肤</h2>
            <p>{theme === "dark" ? "深色模式" : "浅色模式"}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭皮肤图库"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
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
        <div className="skin-gallery-grid">
          {results.slice(page * pageSize, (page + 1) * pageSize).map((skin) => (
            <button
              key={skin.id ?? "original"}
              type="button"
              className="skin-gallery-card"
              aria-pressed={skin.id === value}
              onClick={() => {
                onChange(skin.id);
                dialog.current?.close();
              }}
            >
              <Preview skin={skin.id} size={46} />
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

export default function MascotSkinPicker({ theme, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="settings-row skin-setting">
      <div>
        玩偶皮肤
        <small>
          {theme === "dark" ? "深色模式" : "浅色模式"} ·{" "}
          {value ? SKINS[value].title : "原版"}
        </small>
      </div>
      <button
        type="button"
        className="skin-setting-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Preview skin={value} size={28} />
        更换皮肤
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {open && (
        <Gallery
          theme={theme}
          value={value}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
