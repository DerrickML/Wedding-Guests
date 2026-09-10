import { AdminScreen } from "@/components/admin/admin-screen";
export default async function AdminGuestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdminScreen section="guest" guestId={id} />;
}
