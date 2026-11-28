"use client";
import { Suspense } from "react";
import { CreateExamination } from "@/components/create-exam";
import { Spinner } from "@/components/ui";

export default function CreatePage() {
  // useSearchParams needs a Suspense boundary during the production build.
  return (
    <Suspense fallback={<Spinner />}>
      <CreateExamination />
    </Suspense>
  );
}
