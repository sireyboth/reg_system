"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Pencil, Plus, Trash } from "@/components/icons";
import { Badge, ButtonLink, Card, ConfirmationDialog, DataTable, EmptyState, PageContainer, PageHeader, Pagination, RowActions, SearchInput, useToast, type DataTableColumn } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { CertificateBadge } from "@/features/students/certificate-fields";
import { ChoiceSelect, formatDate } from "@/features/students/shared";
import { useAuth } from "@/providers/auth-provider";
import { certificateProgress, certificatesApi, type CertificateRecord } from "./api";

/** Certificate details typed by hand from the school system's request. Standalone from the student list. */
export function CertificatesView() {
  const { can } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [degree, setDegree] = useState("");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<CertificateRecord | null>(null);

  const query = { search: search || undefined, degree: degree || undefined, page };
  const { data, loading, error, refetch } = useRequest((signal) => certificatesApi.list(query, signal), query);

  const columns: DataTableColumn<CertificateRecord>[] = [
    { key: "student_code", header: "ID", cell: (r) => <span className="font-mono">{r.student_code || "—"}</span> },
    {
      key: "name",
      header: "Name",
      cell: (r) => (
        <div className="min-w-0">
          <p className="font-medium">{[r.en_surname, r.en_given_name].filter(Boolean).join(" ") || "—"}</p>
          <p className="text-xs text-fg-muted">{[r.kh_surname, r.kh_given_name].filter(Boolean).join(" ")}</p>
        </div>
      ),
    },
    { key: "major", header: "Batch · Major", hideBelow: "md", cell: (r) => [r.batch, r.major].filter(Boolean).join(" · ") || "—" },
    {
      key: "degree",
      header: "Degree",
      hideBelow: "md",
      // Records whose degree is empty (or not Associate/Bachelor) are easy to spot here and via the filter above.
      cell: (r) => (r.degree_label ? r.degree_label : <Badge tone="warning" dot>Set the degree</Badge>),
    },
    { key: "academic_year", header: "Academic year", hideBelow: "lg", cell: (r) => r.academic_year || "—" },
    { key: "updated_at", header: "Updated", hideBelow: "lg", cell: (r) => formatDate(r.updated_at) || "—" },
    {
      key: "progress",
      header: "Certificate fields",
      cell: (r) => {
        const p = certificateProgress(r.missing);
        return <CertificateBadge done={p.done} total={p.total} />;
      },
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (r) => (
        <RowActions
          subject={r.en_surname || r.student_code || `#${r.id}`}
          actions={[
            { id: "edit", label: "Edit", icon: Pencil, onSelect: () => router.push(`/certificates/${r.id}/edit`), hidden: !can("certificates.update") },
            { id: "delete", label: "Delete", icon: Trash, danger: true, onSelect: () => setDeleting(r), hidden: !can("certificates.delete") },
          ]}
        />
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Certificates"
        description="Everything a certificate needs, typed from the school system: details, payments, scores and registers. Kept separate from the student list."
        actions={
          can("certificates.create") && (
            <ButtonLink href="/certificates/new" leftIcon={Plus}>
              Add certificate record
            </ButtonLink>
          )
        }
      />
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
          <SearchInput
            placeholder="Search ID or name, English or Khmer…"
            debounceMs={300}
            onSearch={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <ChoiceSelect
            aria-label="Filter by degree"
            emptyLabel="All degrees"
            containerClassName="sm:w-56"
            value={degree}
            onChange={(v) => {
              setDegree(v);
              setPage(1);
            }}
            options={[
              { value: "unset", label: "Degree not set" },
              { value: "associate", label: "Associate" },
              { value: "bachelor", label: "Bachelor" },
            ]}
          />
        </div>
        <DataTable
          columns={columns}
          rows={data?.data}
          getRowId={(r) => r.id}
          loading={loading}
          error={error}
          onRetry={refetch}
          onRowClick={can("certificates.update") ? (r) => router.push(`/certificates/${r.id}/edit`) : undefined}
          empty={
            <EmptyState
              icon={FileText}
              title={search || degree ? "No certificate records found" : "No certificate records yet"}
              description={search || degree ? "Try another ID, name or filter." : "Add the details from a student's certificate request."}
            />
          }
        />
        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.last_page ?? 1} total={data?.total} pageSize={25} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await certificatesApi.remove(deleting.id);
          toast.success("Certificate record deleted");
          setDeleting(null);
          refetch();
        }}
        title="Delete this certificate record?"
        description={deleting ? `${[deleting.en_surname, deleting.en_given_name].filter(Boolean).join(" ") || deleting.student_code} will be removed from the list. The change is kept in the activity log.` : ""}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}
