"use client";

import { Plus } from "@/components/icons";
import { Button, Card, useToast } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useState } from "react";
import { useAuth } from "@/providers/auth-provider";
import type { CertificateRecord } from "@/features/certificates/api";
import type { Lookups } from "@/features/students/api";
import { lettersApi } from "./api";
import { LetterFormModal } from "./letter-form-modal";
import { LetterTable } from "./letter-table";

/** Outgoing letters of one certificate record (no longer shown on the student page; letters link to certificate records). */
export function StudentLetters({ student, lookups, onChanged }: { student: CertificateRecord; lookups: Lookups; onChanged?: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => lettersApi.list({ certificate_record_id: String(student.id) }, signal), ["student-letters", student.id]);

  return (
    <div className="pt-4">
      <Card
        flush
        title="Outgoing letters"
        description="Letters and certificates numbered for this record."
        actions={
          can("letters.create") && (
            <Button size="sm" leftIcon={Plus} onClick={() => setAdding(true)}>
              Add letter
            </Button>
          )
        }
      >
        <LetterTable
          letters={data?.data}
          lookups={lookups}
          loading={loading}
          error={error}
          onRetry={refetch}
          onChanged={() => {
            refetch();
            onChanged?.();
          }}
          emptyTitle="No letters for this student"
          showPerson={false}
        />
      </Card>
      {adding && (
        <LetterFormModal
          letter={null}
          lookups={lookups}
          record={student}
          onClose={() => setAdding(false)}
          onSaved={(l) => {
            setAdding(false);
            toast.success(`Number ${l.reference} taken`);
            refetch();
          }}
        />
      )}
    </div>
  );
}
