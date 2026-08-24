package v1

import (
	"testing"
	"time"

	"github.com/wolfhead/pactline/internal/domain"
	"github.com/wolfhead/pactline/internal/store"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestTaskFromDomainIncludesBoundedCurrentWorkSummaries(t *testing.T) {
	now := time.Date(2026, 8, 24, 8, 0, 0, 0, time.UTC)
	userID := uuid.New()
	claimID := uuid.New()
	issueID := uuid.New()
	task := store.TaskWithRelations{
		Task: domain.Task{
			ID: uuid.New(), Number: 42, Version: 3,
			Title: "Current work projection", Context: "Context", ExpectedResult: "Result",
			Phase: domain.TaskPhaseInProgress, Activity: domain.TaskActivityNeedsResolution,
			ReviewCycle: 1, MainThreadID: uuid.New(), Priority: domain.TaskPriorityHigh,
			CreatorID: userID, ProjectID: uuid.New(), CreatedAt: now, UpdatedAt: now,
		},
		Creator: domain.UserRef{ID: userID, Name: "Owner"},
		Project: store.ProjectRef{ID: uuid.New(), Number: 5, Name: "Pactline"},
		Labels:  []domain.Label{}, Children: []store.TaskRelationRef{},
		Dependencies: []store.TaskRelationRef{}, Dependents: []store.TaskRelationRef{},
		ActiveClaim: &store.TaskActiveClaimSummary{
			ID: claimID, Stage: domain.TaskClaimStageExecution,
			ClaimedByType: domain.ActorTypeAgent, ClaimedByRef: "agent-run/example",
			SubjectUserID: userID, ClientKind: "codex", UpdatedAt: now,
		},
		ActiveIssue: &store.TaskActiveIssueSummary{
			ID: issueID, IssueType: domain.IssueThreadTypeDecisionRequired,
		},
	}

	response := taskFromDomain(task)
	claim, ok := response.ActiveClaim.Get()
	require.True(t, ok)
	require.Equal(t, claimID, claim.ID)
	require.Equal(t, "agent", string(claim.ClaimedBy.Type))
	require.Equal(t, "agent-run/example", claim.ClaimedBy.Ref.Value)
	require.Equal(t, "codex", claim.ClientKind)
	issue, ok := response.ActiveIssue.Get()
	require.True(t, ok)
	require.Equal(t, issueID, issue.ID)
	require.Equal(t, "decision_required", string(issue.IssueType))
}
