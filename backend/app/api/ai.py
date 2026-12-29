from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.dependencies.auth import require_permission
from app.models.user import User
from app.ai.exceptions import AIException
from app.ai.tools.inventory_tool import InventoryTool
from app.schemas.procurement_ai import (
    ProcurementAnalysisRequest,
    ProcurementAnalysisResponse,
)
from app.schemas.ai_insights import AIInsightsResponse
from app.schemas.ai_copilot import CopilotChatRequest, CopilotChatResponse
from app.ai.tools.warehouse_tool import WarehouseTool
from app.ai.tools.shipment_tool import ShipmentTool
from app.services.procurement_ai_service import ProcurementEvaluationError
from app.services.ai_insights_service import AIInsightsService
from app.services.grounded_copilot_service import (
    GroundedCopilotError,
    GroundedCopilotPermissionError,
    GroundedCopilotService,
)
from app.services.procurement_analysis_service import ProcurementAnalysisService
from app.services.rag_generation_service import RagGenerationError
from app.services.audit_service import AuditService

router = APIRouter(
    prefix="/api/ai",
    tags=["AI Copilot"]
)


def _ai_error_response(exc: AIException) -> HTTPException:
    """Turn a reasoning failure into a controlled response.

    Validation problems keep their own message; anything else stays generic
    so internal details are never exposed.
    """

    cause = exc.__cause__
    if isinstance(cause, ProcurementEvaluationError):
        return HTTPException(status_code=cause.status_code, detail=cause.message)
    if isinstance(cause, ValueError) and "Procurement evaluation requires" in str(cause):
        return HTTPException(
            status_code=422,
            detail=(
                "Procurement questions need a product name and a quantity, "
                'for example "Can we order 100 pallets of COVID Vaccine A?"'
            ),
        )
    return HTTPException(
        status_code=503,
        detail="Operational evidence could not be gathered. Please try again.",
    )


inventory_tool = InventoryTool()
warehouse_tool = WarehouseTool()
shipment_tool = ShipmentTool()


@router.get("/inventory-summary")
def inventory_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    return inventory_tool.get_inventory_summary(db)


@router.get("/low-stock")
def low_stock(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    return inventory_tool.get_low_stock_products(db)


@router.get("/expiring")
def expiring_products(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    return inventory_tool.get_expiring_products(db)


@router.get("/warehouse-capacity")
def warehouse_capacity(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    return warehouse_tool.get_capacity_summary(db)


@router.get("/shipment-summary")
def shipment_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    return shipment_tool.get_shipment_summary(db)


@router.get(
    "/insights",
    response_model=AIInsightsResponse,
)
def get_ai_insights(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("insights.view")
    ),
):
    service = AIInsightsService(db)
    insights = service.get_insights()
    insights_data = jsonable_encoder(
        insights
    )

    AuditService.enqueue_log(
        background_tasks,
        action="AI_INSIGHTS_VIEWED",
        resource_type="AI",
        status_code=200,
        request=request,
        user=current_user,
        details={
            "response_generated": True,
            "confidence": insights_data.get("confidence"),
        },
    )

    return insights


@router.post(
    "/copilot/chat",
    response_model=CopilotChatResponse,
)
def copilot_chat(
    request_context: Request,
    background_tasks: BackgroundTasks,
    request: CopilotChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("copilot.use")
    ),
):
    """Executive Copilot, grounded in operational and/or document
    evidence depending on the question (see `GroundedCopilotService`).

    Operational-only questions continue to use the existing deterministic
    Copilot pipeline unchanged - no LLM call, no behavior change. Document
    evidence is only ever retrieved on the caller's behalf if they also
    hold `rag.query`; `copilot.use` alone never grants document access.
    """

    service = GroundedCopilotService(db, current_user)

    try:
        response = service.chat(request.message)
    except GroundedCopilotPermissionError as exc:
        raise HTTPException(
            status_code=403,
            detail=f"Permission '{exc.permission_name}' required.",
        )
    except GroundedCopilotError:
        raise HTTPException(
            status_code=503,
            detail="AI generation is temporarily unavailable. Please try again.",
        )
    except RagGenerationError:
        raise HTTPException(
            status_code=503,
            detail=(
                "Document retrieval or answer generation is temporarily "
                "unavailable. Please try again."
            ),
        )
    except AIException as exc:
        raise _ai_error_response(exc) from exc

    response_data = jsonable_encoder(
        response
    )

    AuditService.enqueue_log(
        background_tasks,
        action="COPILOT_CHAT",
        resource_type="AI",
        status_code=200,
        request=request_context,
        user=current_user,
        details={
            "prompt": request.message,
            "response_generated": True,
            "tools_used": response_data.get("tools_used"),
            "tool_execution": response_data.get("tool_execution"),
            "intent": response_data.get("intent"),
            "evidence_requirement": response_data.get("evidence_requirement"),
            "grounded": response_data.get("grounded"),
        },
    )

    return response


@router.post(
    "/procurement/analyze",
    response_model=ProcurementAnalysisResponse,
)
def analyze_procurement(
    request_context: Request,
    background_tasks: BackgroundTasks,
    request: ProcurementAnalysisRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(
        require_permission("ai.access")
    ),
):
    service = ProcurementAnalysisService(db)

    try:
        response = service.analyze(
            product_id=request.product_id,
            supplier_id=request.supplier_id,
            requested_quantity=request.requested_quantity,
        )
        response_data = jsonable_encoder(
            response
        )

        AuditService.enqueue_log(
            background_tasks,
            action="AI_PROCUREMENT_ANALYSIS",
            resource_type="AI",
            status_code=200,
            request=request_context,
            user=current_user,
            details={
                "product_id": request.product_id,
                "supplier_id": request.supplier_id,
                "requested_quantity": request.requested_quantity,
                "decision": response_data.get("decision"),
                "response_generated": True,
                "tool_execution": response_data.get("tool_execution"),
            },
        )

        return response
    except ProcurementEvaluationError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.message,
        ) from exc
    except AIException as exc:
        raise _ai_error_response(exc) from exc
