'use strict';

const PERMISSIONS = Object.freeze({
  HEALTH_ACTIVITY_SUMMARY: 'health.activity_summary',
  HEALTH_STEPS: 'health.steps',
  HEALTH_EXERCISE_SESSIONS: 'health.exercise_sessions',
  CALENDAR_SCHEDULE: 'calendar.schedule'
});

const TOOL_MAP = Object.freeze({
  'mcp_health_activity_summary': {
    permission: PERMISSIONS.HEALTH_ACTIVITY_SUMMARY,
    externalName: 'health.read_activity_summary',
    description: 'Read a permitted health activity summary for a date range.',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
      },
      required: ['startDate', 'endDate'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        minutes: { type: 'integer', minimum: 0 },
        activeDays: { type: 'integer', minimum: 0 },
        activityCount: { type: 'integer', minimum: 0 },
        source: { type: 'string', minLength: 1, maxLength: 128 }
      },
      required: ['startDate', 'endDate', 'minutes', 'activeDays', 'activityCount', 'source'],
      additionalProperties: false
    }
  },
  'mcp_health_steps': {
    permission: PERMISSIONS.HEALTH_STEPS,
    externalName: 'health.read_steps',
    description: 'Read permitted step totals for a date range.',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
      },
      required: ['startDate', 'endDate'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        steps: { type: 'integer', minimum: 0 },
        source: { type: 'string', minLength: 1, maxLength: 128 }
      },
      required: ['startDate', 'endDate', 'steps', 'source'],
      additionalProperties: false
    }
  },
  'mcp_health_exercise_sessions': {
    permission: PERMISSIONS.HEALTH_EXERCISE_SESSIONS,
    externalName: 'health.read_exercise_sessions',
    description: 'Read permitted exercise-session metadata for a date range.',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        limit: { type: 'integer', minimum: 1, maximum: 100 }
      },
      required: ['startDate', 'endDate'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', minLength: 1, maxLength: 128 },
        sessions: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              start: { type: 'string', minLength: 1, maxLength: 64 },
              end: { type: 'string', minLength: 1, maxLength: 64 },
              type: { type: 'string', minLength: 1, maxLength: 64 },
              durationMinutes: { type: 'integer', minimum: 0, maximum: 1440 }
            },
            required: ['start', 'end', 'type', 'durationMinutes'],
            additionalProperties: false
          }
        }
      },
      required: ['source', 'sessions'],
      additionalProperties: false
    }
  },
  'mcp_calendar_schedule': {
    permission: PERMISSIONS.CALENDAR_SCHEDULE,
    externalName: 'calendar.read_schedule',
    description: 'Read a permitted calendar schedule for fitness planning.',
    inputSchema: {
      type: 'object',
      properties: {
        startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
      },
      required: ['startDate', 'endDate'],
      additionalProperties: false
    },
    outputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', minLength: 1, maxLength: 128 },
        events: {
          type: 'array',
          maxItems: 100,
          items: {
            type: 'object',
            properties: {
              start: { type: 'string', minLength: 1, maxLength: 64 },
              end: { type: 'string', minLength: 1, maxLength: 64 },
              title: { type: 'string', minLength: 1, maxLength: 256 },
              busy: { type: 'boolean' }
            },
            required: ['start', 'end', 'title', 'busy'],
            additionalProperties: false
          }
        }
      },
      required: ['source', 'events'],
      additionalProperties: false
    }
  }
});

function providerToolSpecs(grantedPermissions) {
  return Object.entries(TOOL_MAP)
    .filter(([, spec]) => grantedPermissions.has(spec.permission))
    .map(([name, spec]) => ({
      type: 'function',
      function: {
        name,
        description: spec.description,
        parameters: spec.inputSchema
      }
    }));
}

module.exports = { PERMISSIONS, TOOL_MAP, providerToolSpecs };
