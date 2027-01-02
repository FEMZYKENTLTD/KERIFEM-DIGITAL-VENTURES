/**
 * KERIFEM MCP server factory.
 *
 * Stateless, read-only MCP server exposing exactly four tools over public
 * catalogue data. Tool inputs and outputs are validated with Zod. The server
 * holds no session state and has no access to databases, secrets or customer
 * information.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  businessProfileSchema,
  getBusinessProfile,
  getServiceDetail,
  getServiceDetailsSchema,
  searchPortfolio,
  searchPortfolioSchema,
  searchServices,
  searchServicesSchema,
  serviceDetailsSchema,
  serviceSummarySchema,
  portfolioEntrySchema,
} from './public-data';

export const MCP_SERVER_NAME = 'kerifem-digital-ventures';
export const MCP_SERVER_VERSION = '1.0.0';

/** Tool names exposed by this release. `submit_enquiry` is intentionally absent. */
export const MCP_TOOL_NAMES = [
  'search_services',
  'get_service_details',
  'get_business_profile',
  'search_portfolio',
] as const;

/** Wrap a validated payload in the MCP tool-result shape. */
function toolResult(data: Record<string, unknown>, text: string) {
  return {
    content: [{ type: 'text' as const, text }],
    structuredContent: data,
  };
}

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    {
      instructions:
        'Read-only catalogue tools for KERIFEM DIGITAL VENTURES: services, service details, business profile and portfolio. All data is public marketing content.',
    },
  );

  server.registerTool(
    'search_services',
    {
      title: 'Search services',
      description:
        'Search the public KERIFEM service catalogue by name, title, summary or slug. Returns service summaries with their public URLs.',
      inputSchema: searchServicesSchema,
      outputSchema: z.object({ services: z.array(serviceSummarySchema) }),
    },
    async (args) => {
      const parsed = searchServicesSchema.parse(args);
      const services = searchServices(parsed.query).map((service) =>
        serviceSummarySchema.parse(service),
      );
      return toolResult({ services }, JSON.stringify({ services }));
    },
  );

  server.registerTool(
    'get_service_details',
    {
      title: 'Get service details',
      description:
        'Return the full public detail for one KERIFEM service: offer, deliverables, delivery process, planning timeline, budget band and FAQs.',
      inputSchema: getServiceDetailsSchema,
      outputSchema: serviceDetailsSchema,
    },
    async (args) => {
      const parsed = getServiceDetailsSchema.parse(args);
      const detail = getServiceDetail(parsed.slug);
      if (!detail) {
        throw new Error(`Unknown service slug: ${parsed.slug}`);
      }
      return toolResult(serviceDetailsSchema.parse(detail), JSON.stringify(detail));
    },
  );

  server.registerTool(
    'get_business_profile',
    {
      title: 'Get business profile',
      description:
        'Return the verified public business profile for KERIFEM DIGITAL VENTURES: brand details, public contact channels and the service catalogue.',
      inputSchema: undefined,
      outputSchema: businessProfileSchema,
    },
    async () => {
      const profile = businessProfileSchema.parse(getBusinessProfile());
      return toolResult(profile, JSON.stringify(profile));
    },
  );

  server.registerTool(
    'search_portfolio',
    {
      title: 'Search portfolio',
      description:
        'Search the public KERIFEM portfolio by id, status, problem, solution or feature. Returns portfolio entries with their public URLs.',
      inputSchema: searchPortfolioSchema,
      outputSchema: z.object({ entries: z.array(portfolioEntrySchema) }),
    },
    async (args) => {
      const parsed = searchPortfolioSchema.parse(args);
      const entries = searchPortfolio(parsed.query).map((entry) =>
        portfolioEntrySchema.parse(entry),
      );
      return toolResult({ entries }, JSON.stringify({ entries }));
    },
  );

  return server;
}
