import { WorkspaceHeader } from "../components/workspace/WorkspaceHeader";
import { WorkspaceShell } from "../components/workspace/WorkspaceShell";

type PageProps = {
  searchParams: Promise<{ artikel?: string }>;
};

export default async function AiStudioWorkspacePage({ searchParams }: PageProps) {
  const { artikel } = await searchParams;

  return (
    <>
      <WorkspaceHeader />
      <WorkspaceShell articleId={artikel ?? ""} />
    </>
  );
}
