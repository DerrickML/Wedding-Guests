import { notFound } from "next/navigation";
import { AdminScreen } from "@/components/admin/admin-screen";
const sections = [
  "guests",
  "tables",
  "users",
  "checkins",
  "import",
  "export",
  "backups",
  "audit",
  "settings",
  "system",
];
export default async function AdminSectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { section } = await params;
  if (!sections.includes(section)) notFound();
  const search = await searchParams;
  const query = Object.fromEntries(
    Object.entries(search).map(([key, value]) => [
      key,
      Array.isArray(value) ? value[0] : value,
    ]),
  );
  return <AdminScreen section={section} query={query} />;
}
