import HandbookDocsShell from "./handbook/HandbookDocsShell";

export default function Handbook({ initialArticleId = "quick-start-faq" }: { initialArticleId?: string }) {
    return <HandbookDocsShell initialArticleId={initialArticleId} />;
}
