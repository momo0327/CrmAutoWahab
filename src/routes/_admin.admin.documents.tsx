import { createFileRoute } from "@tanstack/react-router";
import { DocumentLibrary } from "@/components/documents/DocumentLibrary";
import { DocumentsHeader } from "@/components/documents/shared";

export const Route = createFileRoute("/_admin/admin/documents")({ component: AdminDocuments });

function AdminDocuments() {
  return (
    <div className="p-8 space-y-6 w-full">
      <DocumentsHeader description="Upload company lists and share them with your employees." />
      <DocumentLibrary scope="all" />
    </div>
  );
}
