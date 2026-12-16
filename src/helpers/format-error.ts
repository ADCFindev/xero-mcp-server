import { AxiosError } from "axios";

interface XeroSdkProblem {
  title?: string;
  detail?: string;
  status?: number;
}

interface XeroSdkError {
  response: {
    statusCode: number;
    body?: {
      httpStatusCode?: string;
      problem?: XeroSdkProblem;
      Detail?: string;
      Message?: string;
      Elements?: { ValidationErrors?: { Message?: string }[] }[];
    };
  };
}

function isXeroSdkError(error: unknown): error is XeroSdkError {
  if (typeof error !== "object" || error === null) return false;
  const response = (error as { response?: unknown }).response;
  if (typeof response !== "object" || response === null) return false;
  return typeof (response as { statusCode?: unknown }).statusCode === "number";
}

// xero-node often rejects with a JSON string of {response, body}, and that string
// carries the request headers. Parse it so it goes through the same whitelist.
function parseSdkString(error: unknown): unknown {
  if (typeof error !== "string") return error;
  try {
    return JSON.parse(error) as unknown;
  } catch {
    return error;
  }
}

function formatHttpStatus(status: number): string {
  switch (status) {
    case 401:
      return "Authentication failed. For attachment endpoints, also verify that the Xero connection is authorised for the attachments scope.";
    case 403:
      return "Xero denied access to this resource. Verify the required Xero scope/permission for this endpoint.";
    case 404:
      return "The requested resource was not found in Xero.";
    case 429:
      return "Too many requests to Xero. Please try again in a moment.";
    default:
      return "";
  }
}

/**
 * Format error messages for return to the LLM.
 *
 * Never stringify unknown error objects — the xero-node SDK rejects with a
 * plain object whose `request.headers.authorization` field contains the
 * caller's Bearer token. Whitelist the fields we extract so secrets never
 * reach the response.
 */
export function formatError(thrown: unknown): string {
  const error = parseSdkString(thrown);

  if (error instanceof AxiosError) {
    const status = error.response?.status;
    const data = error.response?.data as
      | {
          Detail?: unknown;
          Message?: unknown;
          Elements?: { ValidationErrors?: { Message?: unknown }[] }[];
          BankTransfers?: { ValidationErrors?: { Message?: unknown }[] }[];
        }
      | undefined;
    const detail = typeof data?.Detail === "string" ? data.Detail : undefined;

    if (status !== undefined) {
      const mapped = formatHttpStatus(status);
      if (mapped) return mapped;
    }

    // Accounting API 400s carry their reasons in Message / ValidationErrors; whitelist the text only.
    const validationMessages = [...(data?.Elements ?? []), ...(data?.BankTransfers ?? [])]
      .flatMap((element) => element?.ValidationErrors ?? [])
      .map((validationError) => validationError?.Message)
      .filter((message): message is string => typeof message === "string" && message.length > 0);
    if (validationMessages.length > 0) {
      return `${status ?? ""} ${typeof data?.Message === "string" ? data.Message : "Validation error"}: ${validationMessages.join(" ")}`.trim();
    }
    if (typeof data?.Message === "string" && data.Message.length > 0) {
      return `${status ?? ""} ${data.Message}`.trim();
    }
    return detail || "An error occurred while communicating with Xero.";
  }

  if (isXeroSdkError(error)) {
    const status = error.response.statusCode;
    const mapped = formatHttpStatus(status);
    if (mapped) return mapped;

    const body = error.response.body;

    // Accounting API validation failures (e.g. an edit Xero refuses) list
    // their reasons under Elements[].ValidationErrors[].Message.
    const validationMessages = (body?.Elements ?? [])
      .flatMap((element) => element?.ValidationErrors ?? [])
      .map((validationError) => validationError?.Message)
      .filter((message): message is string => typeof message === "string" && message.length > 0);
    if (validationMessages.length > 0) {
      return `${status} ${body?.Message ?? "Validation error"}: ${validationMessages.join(" ")}`;
    }

    const problem = body?.problem;
    const title = problem?.title ?? body?.httpStatusCode ?? "HTTP error";
    const detail = problem?.detail ?? body?.Detail;
    return detail ? `${status} ${title}: ${detail}` : `${status} ${title}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "An unexpected error occurred while communicating with Xero.";
}
