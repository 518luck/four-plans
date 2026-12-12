import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useRef, useState } from "react";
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
  const renameButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState(theme);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const value = appearance.skins[target];
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState("");
  const [page, setPage] = useState(() => pageOf(value));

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
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (nameDraft !== null && details.reason === "escape-key") {
          if (document.activeElement !== nameInput.current) finishRename(false);
          return;
        }
        onClose();
      }}
    >
      <DialogContent className="skin-gallery" showCloseButton={false}>
        <div className="skin-gallery-content">
          <header className="skin-gallery-header">
            <DialogTitle className={nameDraft !== null ? "sr-only" : undefined}>
              {appearance.name}的皮肤
            </DialogTitle>
            {nameDraft === null ? (
              <Button
                variant="ghost"
                size="icon-sm"
                ref={renameButton}
                type="button"
                aria-label="修改名字"
                title="修改名字"
                onClick={() => setNameDraft(appearance.name)}
              >
                <Pencil size={14} />
              </Button>
            ) : (
              <div className="skin-gallery-rename">
                <Input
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
                <Button
                  size="sm"
                  type="button"
                  aria-label="保存名字"
                  onClick={() => finishRename(true)}
                >
                  保存
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  aria-label="取消改名"
                  onClick={() => finishRename(false)}
                >
                  取消
                </Button>
              </div>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label="关闭皮肤图库"
              onClick={onClose}
            >
              <X size={18} />
            </Button>
          </header>
          <div className="skin-gallery-target">
            <div
              className="segmented-control shrink-0 gap-0.5"
              role="group"
              aria-label="设置哪种主题的皮肤"
            >
              {(["light", "dark"] as const).map((mode) => (
                <Button
                  variant="ghost"
                  key={mode}
                  type="button"
                  className="skin-gallery-mode"
                  aria-pressed={target === mode}
                  onClick={() => {
                    setTarget(mode);
                    if (!term && !series)
                      setPage(pageOf(appearance.skins[mode]));
                  }}
                >
                  {mode === "light" ? <Sun size={14} /> : <Moon size={14} />}
                  {mode === "light" ? "浅色" : "深色"}
                </Button>
              ))}
            </div>
            <span aria-live="polite">已选 {skinTitle(value)}</span>
          </div>
          <div className="skin-gallery-filters">
            <Label className="skin-gallery-search">
              <Search size={15} aria-hidden="true" />
              <Input
                type="search"
                aria-label="搜索皮肤名称或编号"
                placeholder="搜索名称或 #编号"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </Label>
            <NativeSelect
              aria-label="皮肤系列"
              value={series}
              onChange={(event) => {
                setSeries(event.target.value);
                setPage(0);
              }}
            >
              <NativeSelectOption value="">全部系列</NativeSelectOption>
              <NativeSelectOption value="featured">官方精选</NativeSelectOption>
              {SKIN_SERIES.map(({ id, title }) => (
                <NativeSelectOption key={id} value={id}>
                  {title}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="skin-gallery-grid" data-preview-theme={target}>
            {results
              .slice(page * pageSize, (page + 1) * pageSize)
              .map((skin) => (
                <Button
                  variant="ghost"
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
                </Button>
              ))}
            {results.length === 0 && (
              <p className="skin-gallery-empty" role="status">
                没有匹配的皮肤
                {series && term && (
                  <Button
                    variant="ghost"
                    type="button"
                    className="skin-gallery-search-all"
                    onClick={() => {
                      setSeries("");
                      setPage(0);
                    }}
                  >
                    在全部皮肤中搜索
                  </Button>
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
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                disabled={page === 0}
                aria-label="上一页皮肤"
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <span aria-live="polite">
                {page + 1} / {pageCount}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                disabled={page + 1 === pageCount}
                aria-label="下一页皮肤"
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </Button>
            </footer>
          )}
        </div>
      </DialogContent>
    </Dialog>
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
      <Button
        variant="ghost"
        type="button"
        className="skin-setting-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        名字与皮肤
        <ChevronRight size={14} aria-hidden="true" />
      </Button>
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
