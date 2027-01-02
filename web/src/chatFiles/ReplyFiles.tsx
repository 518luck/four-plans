import {
  Download,
  FileSpreadsheet,
  FileText,
  Presentation,
} from "lucide-react";
import type { DeliveryFile } from "./artifacts";
import "./reply-files.css";

const kinds = {
  docx: { label: "文档", Icon: FileText },
  pdf: { label: "文档", Icon: FileText },
  pptx: { label: "演示文稿", Icon: Presentation },
  xlsx: { label: "电子表格", Icon: FileSpreadsheet },
  log: { label: "完整输出", Icon: FileText },
} satisfies Record<DeliveryFile["format"], unknown>;

function baseName(name: string) {
  return name.replace(/\.[^.]+$/, "") || name;
}

export default function ReplyFiles({
  files,
  zip,
}: {
  files: DeliveryFile[];
  zip?: string;
}) {
  if (!files.length) return null;
  return (
    <div className="chat-reply-files">
      <ul aria-label="回复文件">
        {files.map((file) => {
          const { label, Icon } = kinds[file.format];
          const title = baseName(file.name);
          const downloadOnly = file.format === "log";
          return (
            <li
              key={file.url}
              className="chat-reply-file"
              data-format={file.format}
            >
              <a
                className="chat-reply-file-open"
                href={file.url}
                title={file.name}
                aria-label={`${downloadOnly ? "下载" : "打开"} ${file.name}`}
                {...(downloadOnly ? { download: file.name } : {})}
              >
                <span className="chat-reply-file-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="chat-reply-file-text">
                  <span className="chat-reply-file-name">{title}</span>
                  <span className="chat-reply-file-meta">
                    {label} · {file.format.toUpperCase()}
                  </span>
                </span>
              </a>
              {!downloadOnly && (
                <a
                  className="chat-reply-file-download"
                  href={file.url}
                  download={file.name}
                  title={`下载 ${file.name}`}
                  aria-label={`下载 ${file.name}`}
                >
                  <Download aria-hidden="true" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {zip && (
        <a className="chat-reply-files-zip" href={zip} download>
          <Download aria-hidden="true" />
          全部下载
        </a>
      )}
    </div>
  );
}
