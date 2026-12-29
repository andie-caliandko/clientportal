/** A teammate's document shown on the page: PDFs and images. Anything else gets a link. */
export function DocPreview({ title, fileName, url }: { title: string; fileName: string; url: string | null }) {
  if (!url) return <p className="note">This file can&apos;t be opened right now. Refresh to try again.</p>;
  if (/\.pdf$/i.test(fileName)) return <iframe className="doc-embed" src={`${url}#view=FitH&navpanes=0`} title={title} loading="lazy" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (/\.(png|jpe?g|webp|gif)$/i.test(fileName)) return <img className="doc-embed-img" src={url} alt={title} loading="lazy" />;
  return <p className="note">This kind of file can&apos;t be shown here. Open it to view it, or upload it as a PDF to see it on the page.</p>;
}
