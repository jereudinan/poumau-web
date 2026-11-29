import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import "./admin.css";

type Tab = "inquiries" | "products" | "news" | "stores";
type Item = Record<string, any>;
const labels: Record<Tab, string> = {
  inquiries: "문의 관리",
  products: "상품 관리",
  news: "소식 관리",
  stores: "오프라인 매장",
};
const empty: Record<Exclude<Tab, "inquiries">, Item> = {
  products: {
    slug: "",
    name: "",
    category: "파우치·가방",
    thumbnail_url: null,
    image_urls: [],
    alt_text: "",
    summary: "",
    description: "",
    smartstore_url: null,
    status: "available",
    is_visible: false,
    is_featured: false,
    sort_order: 0,
  },
  news: {
    slug: "",
    title: "",
    thumbnail_url: null,
    alt_text: "",
    body: "",
    external_url: null,
    is_visible: false,
    published_at: new Date().toISOString().slice(0, 10),
  },
  stores: {
    name: "",
    address: "",
    hours: null,
    image_url: null,
    alt_text: "",
    naver_map_url: "",
    description: "",
    is_visible: false,
    sort_order: 0,
  },
};

async function api<T extends Record<string, any> = Record<string, any>>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let data: Record<string, any> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, any>;
    } catch {
      if (!response.ok)
        throw new Error(
          text
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim() || `요청에 실패했습니다. (${response.status})`,
        );
    }
  }
  if (!response.ok)
    throw new Error(
      String(data.message ?? `요청에 실패했습니다. (${response.status})`),
    );
  return data as T;
}
function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-|-$/g, "")
    .replace(/[가-힣]/g, (char) => `u${char.charCodeAt(0).toString(16)}`);
}
async function toWebp(file: File) {
  if (file.type === "image/webp" && file.size <= 10 * 1024 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const max = 2000;
  const scale = Math.min(1, max / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(new Error("이미지를 변환하지 못했습니다.")),
      "image/webp",
      0.86,
    ),
  );
  return new File([blob], `${file.name.replace(/\.[^.]+$/, "")}.webp`, {
    type: "image/webp",
  });
}

export default function AdminApp({
  initialTab = "inquiries",
}: {
  initialTab?: Tab;
}) {
  const [tab] = useState<Tab>(initialTab);
  const [items, setItems] = useState<Item[]>([]);
  const [editing, setEditing] = useState<Item | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  async function load() {
    setLoading(true);
    setMessage("");
    try {
      const url =
        tab === "inquiries"
          ? `/api/admin/inquiries?q=${encodeURIComponent(query)}&status=${status}`
          : `/api/admin/content?resource=${tab}`;
      setItems((await api<{ items: Item[] }>(url)).items);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "불러오지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    setEditing(null);
    void load();
  }, [tab]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing || uploading || tab === "inquiries") return;
    setMessage("");
    setLoading(true);
    try {
      const method = editing.id ? "PUT" : "POST";
      await api(`/api/admin/content?resource=${tab}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(editing),
      });
      setEditing(null);
      setMessage("저장했습니다.");
      await load();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "저장하지 못했습니다.",
      );
    } finally {
      setLoading(false);
    }
  }
  async function remove(item: Item) {
    if (
      !confirm(
        `“${item.name ?? item.title}” 항목을 영구 삭제할까요? 이 작업은 되돌릴 수 없습니다.`,
      )
    )
      return;
    await api(`/api/admin/content?resource=${tab}&id=${item.id}`, {
      method: "DELETE",
    });
    await load();
  }
  function openEditor(item: Item) {
    let imageUrls: unknown[] = [];
    if (Array.isArray(item.image_urls)) {
      imageUrls = item.image_urls;
    } else if (typeof item.image_urls === "string") {
      try {
        const parsed = JSON.parse(item.image_urls);
        imageUrls = Array.isArray(parsed) ? parsed : [];
      } catch {
        imageUrls = [];
      }
    }
    setEditing({
      ...item,
      is_visible: Boolean(item.is_visible),
      ...(tab === "products"
        ? { is_featured: Boolean(item.is_featured), image_urls: imageUrls }
        : {}),
    });
  }
  async function complete(item: Item) {
    const result = prompt("처리 결과를 입력해 주세요.");
    if (!result?.trim()) return;
    await api("/api/admin/inquiries", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id, status: "completed", result }),
    });
    await load();
  }
  const [uploading, setUploading] = useState(false);
  async function upload(event: ChangeEvent<HTMLInputElement>, field: string) {
    const source = event.target.files?.[0];
    if (!source || !editing || uploading) return;
    setUploading(true);
    event.target.value = "";
    setMessage("이미지를 최적화하고 있습니다…");
    try {
      const file = field === "detail_image_url" ? source : await toWebp(source);
      const data = new FormData();
      data.append("file", file);
      const result = await api<{ url: string }>("/api/admin/upload", {
        method: "POST",
        body: data,
      });
      setEditing(current => current && current.id === editing.id ? {
        ...current,
        [field]: field === "image_urls" ? [...(current.image_urls ?? []), result.url] : result.url,
      } : current);
      setMessage("이미지를 업로드했습니다.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "업로드하지 못했습니다.",
      );
    } finally {
      setUploading(false);
    }
  }
  const field = (
    key: string,
    label: string,
    type = "text",
    required = false,
  ) => (
    <label className="admin-field">
      <span>
        {label}
        {required && " *"}
      </span>
      {type === "textarea" ? (
        <textarea
          required={required}
          value={editing?.[key] ?? ""}
          onChange={(e) => setEditing({ ...editing, [key]: e.target.value })}
        />
      ) : (
        <input
          type={type}
          required={required}
          value={editing?.[key] ?? ""}
          onChange={(e) =>
            setEditing({
              ...editing,
              [key]:
                type === "number"
                  ? Number(e.target.value)
                  : e.target.value || null,
            })
          }
        />
      )}
    </label>
  );
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <a href="/" className="admin-brand">
          <img src="/images/brand/poumau-word-white.png" alt="POUMAU" />
          <span>관리자</span>
        </a>
        <nav>
          {(Object.keys(labels) as Tab[]).map((key) => (
            <a
              className={tab === key ? "active" : ""}
              href={`/admin?tab=${key}`}
              key={key}
            >
              {labels[key]}
            </a>
          ))}
        </nav>
        <a href="/" className="admin-back">
          ← 사이트로 돌아가기
        </a>
      </aside>
      <main className="admin-main">
        <header className="admin-head">
          <div>
            <p>POUMAU CMS</p>
            <h1>{labels[tab]}</h1>
          </div>
          {tab !== "inquiries" && (
            <button
              className="admin-primary"
              onClick={() => setEditing(structuredClone(empty[tab]))}
            >
              새 항목 등록
            </button>
          )}
        </header>
        {message && <p className="admin-message">{message}</p>}
        {tab === "inquiries" ? (
          <>
            <div className="admin-tools">
              <input
                placeholder="문의번호·연락처·내용 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">전체 상태</option>
                <option value="new">신규</option>
                <option value="completed">완료</option>
              </select>
              <button onClick={load}>검색</button>
            </div>
            <div className="admin-list">
              {items.map((item) => (
                <article className="inquiry-card" key={item.id}>
                  <div className="inquiry-top">
                    <span className={`status ${item.status}`}>
                      {item.status === "new" ? "신규" : "완료"}
                    </span>
                    <strong>{item.inquiry_no}</strong>
                    <time>{item.created_at}</time>
                  </div>
                  <dl>
                    <div>
                      <dt>유형</dt>
                      <dd>{item.inquiry_type}</dd>
                    </div>
                    <div>
                      <dt>연락처</dt>
                      <dd>{item.phone}</dd>
                    </div>
                    {item.name && (
                      <div>
                        <dt>성명</dt>
                        <dd>{item.name}</dd>
                      </div>
                    )}
                    {item.company && (
                      <div>
                        <dt>회사명</dt>
                        <dd>{item.company}</dd>
                      </div>
                    )}
                  </dl>
                  <p className="inquiry-message">{item.message}</p>
                  {item.result && (
                    <div className="result">
                      <strong>처리 결과</strong>
                      <p>{item.result}</p>
                      <small>완료: {item.completed_at}</small>
                    </div>
                  )}
                  {item.status === "new" && (
                    <button
                      className="admin-primary"
                      onClick={() => complete(item)}
                    >
                      완료 처리
                    </button>
                  )}
                </article>
              ))}
              {!loading && !items.length && (
                <p className="admin-empty">표시할 문의가 없습니다.</p>
              )}
            </div>
          </>
        ) : (
          <div className="admin-list content-list">
            {items.map((item) => (
              <article key={item.id}>
                <div>
                  <span className={`visibility ${item.is_visible ? "on" : ""}`}>
                    {item.is_visible ? "공개" : "숨김"}
                  </span>
                  <h3>{item.name ?? item.title}</h3>
                  <p>{item.category ?? item.address ?? item.published_at}</p>
                </div>
                <div>
                    <button onClick={() => openEditor(item)}>
                    수정
                  </button>
                  <button className="danger" onClick={() => remove(item)}>
                    영구 삭제
                  </button>
                </div>
              </article>
            ))}
            {!loading && !items.length && (
              <p className="admin-empty">등록된 콘텐츠가 없습니다.</p>
            )}
          </div>
        )}
        {loading && <div className="admin-loading">처리 중…</div>}
        {editing && tab !== "inquiries" && (
          <div
            className="editor-backdrop"
            onMouseDown={(e) =>
              e.target === e.currentTarget && setEditing(null)
            }
          >
            <form
              className="editor"
              onSubmit={save}
              onInvalid={() =>
                setMessage("* 표시된 필수 항목과 URL 형식을 확인해 주세요.")
              }
            >
              <header>
                <h2>{editing.id ? "콘텐츠 수정" : "새 콘텐츠 등록"}</h2>
                <button type="button" onClick={() => setEditing(null)}>
                  닫기
                </button>
              </header>
              {message && (
                <p className="admin-message" role="alert">
                  {message}
                </p>
              )}
              {tab === "products" && (
                <>
                  {field("name", "상품명", "text", true)}
                  <label className="admin-field">
                    <span>분류 *</span>
                    <select
                      value={editing.category}
                      onChange={(e) =>
                        setEditing({ ...editing, category: e.target.value })
                      }
                    >
                      {[
                        "파우치·가방",
                        "키링·소품",
                        "패션·의류",
                        "시즌·기획 상품",
                      ].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label className="admin-field">
                    <span>슬러그 *</span>
                    <div className="inline">
                      <input
                        required
                        value={editing.slug}
                        onChange={(e) =>
                          setEditing({ ...editing, slug: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            slug: slugify(editing.name),
                          })
                        }
                      >
                        자동 생성
                      </button>
                    </div>
                  </label>
                  {field("summary", "간단 설명", "textarea", true)}
                  {field("brand", "브랜드")}
                  {field("origin", "원산지")}
                  {field("lining", "안감")}
                  {field("outer_material", "겉감")}
                  <label className="admin-field">
                    <span>갤러리 사진 추가</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => upload(e, "image_urls")} />
                  </label>
                  {(editing.image_urls ?? []).map((url: string, index: number) => (
                    <div key={url}>
                      <img className="editor-preview" src={url} alt={`갤러리 사진 ${index + 1}`} />
                      <button type="button" onClick={() => setEditing({...editing, image_urls: editing.image_urls.filter((_: string, i: number) => i !== index)})}>사진 삭제</button>
                    </div>
                  ))}
                  <label className="admin-field">
                    <span>하단 상세 이미지 (최대 10MB)</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => upload(e, "detail_image_url")} />
                  </label>
                  {editing.detail_image_url && <div>
                    <img className="editor-preview" src={editing.detail_image_url} alt="상세 이미지 미리보기" />
                    <button type="button" onClick={() => setEditing({...editing, detail_image_url: null})}>상세 이미지 삭제</button>
                  </div>}
                  {field("smartstore_url", "스마트스토어 URL", "url")}
                  <label className="admin-field">
                    <span>판매 상태</span>
                    <select
                      value={editing.status}
                      onChange={(e) =>
                        setEditing({ ...editing, status: e.target.value })
                      }
                    >
                      <option value="available">판매중</option>
                      <option value="sold_out">품절</option>
                    </select>
                  </label>
                  {field("sort_order", "노출 순서", "number")}
                  <Check
                    label="공개"
                    checked={editing.is_visible}
                    onChange={(v) => setEditing({ ...editing, is_visible: v })}
                  />
                  <Check
                    label="대표 상품"
                    checked={editing.is_featured}
                    onChange={(v) => setEditing({ ...editing, is_featured: v })}
                  />
                </>
              )}
              {tab === "news" && (
                <>
                  {field("title", "제목", "text", true)}
                  <label className="admin-field">
                    <span>슬러그 *</span>
                    <div className="inline">
                      <input
                        required
                        value={editing.slug}
                        onChange={(e) =>
                          setEditing({ ...editing, slug: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            slug: slugify(editing.title),
                          })
                        }
                      >
                        자동 생성
                      </button>
                    </div>
                  </label>
                  {field("body", "본문", "textarea", true)}
                  {field("published_at", "게시일", "date", true)}
                  {field("external_url", "외부 링크", "url")}
                  <Check
                    label="공개"
                    checked={editing.is_visible}
                    onChange={(v) => setEditing({ ...editing, is_visible: v })}
                  />
                </>
              )}
              {tab === "stores" && (
                <>
                  {field("name", "매장명", "text", true)}
                  {field("address", "주소", "text", true)}
                  {field("hours", "운영시간")}
                  {field("description", "간단 정보", "textarea")}
                  {field("naver_map_url", "네이버 지도 URL", "url", true)}
                  {field("sort_order", "노출 순서", "number")}
                  <Check
                    label="공개"
                    checked={editing.is_visible}
                    onChange={(v) => setEditing({ ...editing, is_visible: v })}
                  />
                </>
              )}
              <label className="admin-field">
                <span>대표 이미지 *</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) =>
                    upload(e, tab === "stores" ? "image_url" : "thumbnail_url")
                  }
                />
                {(editing.thumbnail_url || editing.image_url) && (
                  <img
                    className="editor-preview"
                    src={editing.thumbnail_url || editing.image_url}
                    alt="업로드 미리보기"
                  />
                )}
              </label>
              {field("alt_text", "이미지 대체 텍스트", "text", true)}
              <footer>
                <button type="button" onClick={() => setEditing(null)}>
                  취소
                </button>
                <button
                  type="submit"
                  className="admin-primary"
                  disabled={loading}
                >
                  {loading ? "저장 중…" : "저장"}
                </button>
              </footer>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="admin-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
