import type {
  WorkflowDefinition,
  WorkflowValidateRequest,
  WorkflowValidateResponse,
  WorkflowVisualizationGraph,
  WorkflowVisualizerEdge,
  WorkflowVisualizerNode,
  WorkflowVisualizeRequest,
  WorkflowVisualizeResponse
} from "@clawos/shared-types";
import { z } from "zod";
import yaml from "js-yaml";

const workflowStepSchema = z.object({
  id: z.string().trim().min(1),
  tool: z.string().trim().min(1),
  input: z.record(z.string(), z.unknown()).optional(),
  when: z.string().trim().min(1).optional()
});

const workflowDefinitionSchema = z.object({
  name: z.string().trim().min(1),
  version: z.string().trim().min(1).default("v1"),
  steps: z.array(workflowStepSchema).min(1)
});

function parseSource(format: WorkflowValidateRequest["format"], source: string): unknown {
  if (format === "json") {
    return JSON.parse(source);
  }

  return yaml.load(source);
}

export function validateWorkflowSource(input: WorkflowValidateRequest): WorkflowValidateResponse {
  const source = input.source.trim();
  if (!source) {
    return {
      valid: false,
      issues: ["Workflow source cannot be empty"]
    };
  }

  try {
    const parsed = parseSource(input.format, source);
    const validated = workflowDefinitionSchema.safeParse(parsed);
    if (!validated.success) {
      return {
        valid: false,
        issues: validated.error.issues.map((issue) => {
          const path = issue.path.join(".");
          return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
        })
      };
    }

    const workflow: WorkflowDefinition = {
      name: validated.data.name,
      version: validated.data.version,
      steps: validated.data.steps.map((step) => ({
        id: step.id,
        tool: step.tool,
        ...(step.input ? { input: step.input } : {}),
        ...(step.when ? { when: step.when } : {})
      }))
    };

    return {
      valid: true,
      workflow
    };
  } catch (error) {
    return {
      valid: false,
      issues: [error instanceof Error ? error.message : "Unable to parse workflow source"]
    };
  }
}

export function visualizeWorkflowSource(input: WorkflowVisualizeRequest): WorkflowVisualizeResponse {
  const validated = validateWorkflowSource({
    format: input.format,
    source: input.source
  });
  if (!validated.valid || !validated.workflow) {
    return {
      valid: false,
      ...(validated.issues ? { issues: validated.issues } : {})
    };
  }

  return {
    valid: true,
    graph: buildWorkflowVisualizationGraph(validated.workflow)
  };
}

function buildWorkflowVisualizationGraph(workflow: WorkflowDefinition): WorkflowVisualizationGraph {
  const nodes: WorkflowVisualizerNode[] = workflow.steps.map((step, index) => ({
    stepId: step.id,
    tool: step.tool,
    index,
    ...(step.when ? { when: step.when } : {})
  }));

  const edges: WorkflowVisualizerEdge[] = [];
  for (let index = 0; index < workflow.steps.length - 1; index += 1) {
    const currentStep = workflow.steps[index];
    const nextStep = workflow.steps[index + 1];
    if (!currentStep || !nextStep) {
      continue;
    }

    const conditional = Boolean(currentStep.when);
    edges.push({
      id: `${currentStep.id}->${nextStep.id}`,
      fromStepId: currentStep.id,
      toStepId: nextStep.id,
      type: conditional ? "conditional" : "default",
      ...(currentStep.when ? { condition: currentStep.when } : {})
    });
  }

  const entryStepId = workflow.steps[0]?.id;
  const lastStep = workflow.steps[workflow.steps.length - 1];
  const terminalStepIds = lastStep ? [lastStep.id] : [];
  return {
    nodes,
    edges,
    ...(entryStepId ? { entryStepId } : {}),
    terminalStepIds
  };
}
