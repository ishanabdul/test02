from fastapi import FastAPI, APIRouter, HTTPException, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any
from datetime import datetime, timedelta
from enum import Enum
import os
import logging
import uuid
import bcrypt
import jwt
from jwt.exceptions import ExpiredSignatureError, InvalidTokenError
import re
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# JWT Settings
JWT_SECRET = "daryana-couture-secret-key-2025"
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24 * 7  # 1 week

# Security
security = HTTPBearer()

# Create the main app
app = FastAPI(title="Daryana Couture Ops API")
api_router = APIRouter(prefix="/api")

# Enums
class UserRole(str, Enum):
    ADMIN = "Admin"
    DESIGNER = "Designer"
    PRODUCTION_LEAD = "Production Lead"
    COORDINATOR = "Coordinator"
    MANAGER = "Manager"

class OrderStatus(str, Enum):
    ACTIVE = "Active"
    AT_RISK = "At Risk"
    COMPLETED = "Completed"
    ON_HOLD = "On Hold"

class ApprovalStatus(str, Enum):
    PENDING = "Pending"
    APPROVED = "Approved"
    REVISION = "Revision"

class ProductionStageStatus(str, Enum):
    NOT_STARTED = "Not Started"
    IN_PROGRESS = "In Progress"
    DONE = "Done"

class PaymentMethod(str, Enum):
    CASH = "Cash"
    CARD = "Card"
    TRANSFER = "Transfer"
    OTHER = "Other"

class DeliveryStatus(str, Enum):
    NOT_READY = "Not Ready"
    READY = "Ready"
    DELIVERED = "Delivered"

# Database Models
class User(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: EmailStr
    phone: str
    role: UserRole
    hashed_password: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    active: bool = True

class Client(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    phone: str
    email: Optional[EmailStr] = None
    notes: Optional[str] = None
    preferences: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Order(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_id: str
    title: str
    due_date: datetime
    status: OrderStatus = OrderStatus.ACTIVE
    tags: List[str] = Field(default_factory=list)
    assigned_designer_id: Optional[str] = None
    assigned_production_lead_id: Optional[str] = None
    total_amount: Optional[float] = None
    notes: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    created_by_user_id: str
    ai_risk_flag: bool = False
    ai_tags: List[str] = Field(default_factory=list)

class MeasurementVersion(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    version_no: int
    values_json: Dict[str, Any]  # e.g., {"bust": 36, "waist": 30, "hips": 38}
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    locked: bool = False

class Fitting(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    fitting_date: datetime
    notes_text: Optional[str] = None
    notes_audio_url: Optional[str] = None  # Base64 audio data
    approval_status: ApprovalStatus = ApprovalStatus.PENDING
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

class ProductionStage(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    stage_name: str  # Cutting, Embroidery, Stitching, Finishing
    status: ProductionStageStatus = ProductionStageStatus.NOT_STARTED
    assigned_to_user_id: Optional[str] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    blocker_note: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Payment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    amount: float
    paid_date: datetime
    method: PaymentMethod
    reference_text: Optional[str] = None
    created_by_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Delivery(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    order_id: str
    status: DeliveryStatus = DeliveryStatus.NOT_READY
    delivery_date: Optional[datetime] = None
    notes_text: Optional[str] = None
    proof_attachment_url: Optional[str] = None  # Base64 image
    created_at: datetime = Field(default_factory=datetime.utcnow)

class Attachment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    entity_type: str  # Client, Order, Fitting, Payment, Delivery
    entity_id: str
    file_url: str  # Base64 data
    file_type: str  # image, video, pdf
    uploaded_by_user_id: str
    uploaded_at: datetime = Field(default_factory=datetime.utcnow)

# Request Models
class UserCreate(BaseModel):
    name: str
    email: EmailStr
    phone: str
    role: UserRole
    password: str

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class ClientCreate(BaseModel):
    name: str
    phone: str
    email: Optional[EmailStr] = None
    notes: Optional[str] = None
    preferences: Optional[str] = None

class OrderCreate(BaseModel):
    client_id: str
    title: str
    due_date: datetime
    assigned_designer_id: Optional[str] = None
    assigned_production_lead_id: Optional[str] = None
    total_amount: Optional[float] = None
    notes: Optional[str] = None

# Response Models
class UserResponse(BaseModel):
    id: str
    name: str
    email: str
    phone: str
    role: UserRole
    created_at: datetime
    active: bool

class LoginResponse(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse

class DashboardResponse(BaseModel):
    today_fittings: List[Dict]
    at_risk_orders: List[Dict]
    overdue_stages: List[Dict]
    stats: Dict[str, int]

# Utility Functions
def hash_password(password: str) -> str:
    """Hash password using bcrypt"""
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

def verify_password(password: str, hashed: str) -> bool:
    """Verify password against hash"""
    return bcrypt.checkpw(password.encode('utf-8'), hashed.encode('utf-8'))

def create_access_token(data: dict) -> str:
    """Create JWT access token"""
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(hours=JWT_EXPIRATION_HOURS)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_access_token(token: str) -> dict:
    """Decode JWT access token"""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload
    except ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Get current authenticated user"""
    token = credentials.credentials
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    
    user_data = await db.users.find_one({"id": user_id})
    if not user_data:
        raise HTTPException(status_code=401, detail="User not found")
    
    return User(**user_data)

def check_permissions(required_roles: List[UserRole]):
    """Decorator to check user permissions"""
    def permission_dependency(current_user: User = Depends(get_current_user)):
        if current_user.role not in required_roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return current_user
    return permission_dependency

# AI Integration Functions
async def analyze_order_with_ai(order_title: str, notes: str = "") -> Dict[str, Any]:
    """Analyze order text with OpenAI for tags and risk assessment"""
    try:
        from emergentintegrations import OpenAI
        
        # Initialize OpenAI with emergent key
        client = OpenAI(api_key="sk-emergent-474267fE68b0500C3C")
        
        prompt = f"""
Analyze this couture order and provide:
1. Suggested tags from: [Bridal, Heavy Work, Rush, Repeat Client, Formal, Casual, Alterations]
2. Risk assessment (high/medium/low) based on complexity and timeline
3. Suggested buffer days needed

Order Title: {order_title}
Notes: {notes}

Respond in JSON format:
{
  "tags": ["tag1", "tag2"],
  "risk_level": "medium",
  "buffer_days": 3,
  "reasoning": "Brief explanation"
}
"""
        
        response = client.chat.completions.create(
            model="gpt-4o",
            messages=[
                {"role": "system", "content": "You are an expert couture business analyst. Provide concise, practical insights for order management."},
                {"role": "user", "content": prompt}
            ],
            temperature=0.3
        )
        
        import json
        result = json.loads(response.choices[0].message.content)
        return result
    except Exception as e:
        logging.error(f"AI analysis failed: {e}")
        return {"tags": [], "risk_level": "medium", "buffer_days": 2, "reasoning": "AI analysis unavailable"}

# Authentication Routes
@api_router.post("/auth/login", response_model=LoginResponse)
async def login(user_credentials: UserLogin):
    """User login endpoint"""
    user_data = await db.users.find_one({"email": user_credentials.email})
    if not user_data or not verify_password(user_credentials.password, user_data["hashed_password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    if not user_data["active"]:
        raise HTTPException(status_code=401, detail="Account is deactivated")
    
    access_token = create_access_token(data={"sub": user_data["id"]})
    user = UserResponse(**user_data)
    
    return LoginResponse(
        access_token=access_token,
        token_type="bearer",
        user=user
    )

@api_router.post("/auth/register", response_model=UserResponse)
async def register(user_data: UserCreate, current_user: User = Depends(check_permissions([UserRole.ADMIN]))):
    """Register new user (Admin only)"""
    # Check if email exists
    existing_user = await db.users.find_one({"email": user_data.email})
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    # Create user
    hashed_password = hash_password(user_data.password)
    user = User(
        name=user_data.name,
        email=user_data.email,
        phone=user_data.phone,
        role=user_data.role,
        hashed_password=hashed_password
    )
    
    await db.users.insert_one(user.dict())
    return UserResponse(**user.dict())

# Dashboard Routes
@api_router.get("/dashboard", response_model=DashboardResponse)
async def get_dashboard(current_user: User = Depends(get_current_user)):
    """Get role-based dashboard data"""
    today = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow = today + timedelta(days=1)
    
    # Today's fittings
    fittings_cursor = db.fittings.find({
        "fitting_date": {"$gte": today, "$lt": tomorrow}
    })
    today_fittings = await fittings_cursor.to_list(100)
    
    # At-risk orders
    at_risk_cursor = db.orders.find({
        "$or": [
            {"status": OrderStatus.AT_RISK},
            {"ai_risk_flag": True}
        ]
    })
    at_risk_orders = await at_risk_cursor.to_list(100)
    
    # Overdue stages
    overdue_stages = []
    if current_user.role in [UserRole.ADMIN, UserRole.PRODUCTION_LEAD]:
        week_ago = datetime.utcnow() - timedelta(days=7)
        overdue_cursor = db.production_stages.find({
            "status": ProductionStageStatus.IN_PROGRESS,
            "started_at": {"$lt": week_ago}
        })
        overdue_stages = await overdue_cursor.to_list(100)
    
    # Stats
    total_orders = await db.orders.count_documents({"status": {"$ne": OrderStatus.COMPLETED}})
    total_clients = await db.clients.count_documents({})
    
    return DashboardResponse(
        today_fittings=[{**fitting, "_id": str(fitting.get("_id", ""))} for fitting in today_fittings],
        at_risk_orders=[{**order, "_id": str(order.get("_id", ""))} for order in at_risk_orders],
        overdue_stages=[{**stage, "_id": str(stage.get("_id", ""))} for stage in overdue_stages],
        stats={
            "active_orders": total_orders,
            "total_clients": total_clients,
            "today_fittings": len(today_fittings),
            "at_risk_orders": len(at_risk_orders)
        }
    )

# Client Routes
@api_router.post("/clients", response_model=Client)
async def create_client(
    client_data: ClientCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER, UserRole.COORDINATOR]))
):
    """Create new client"""
    client = Client(**client_data.dict())
    await db.clients.insert_one(client.dict())
    return client

@api_router.get("/clients", response_model=List[Client])
async def get_clients(current_user: User = Depends(get_current_user)):
    """Get all clients"""
    clients_cursor = db.clients.find().sort("name", 1)
    clients = await clients_cursor.to_list(1000)
    return [Client(**client) for client in clients]

@api_router.get("/clients/{client_id}", response_model=Client)
async def get_client(client_id: str, current_user: User = Depends(get_current_user)):
    """Get client by ID"""
    client_data = await db.clients.find_one({"id": client_id})
    if not client_data:
        raise HTTPException(status_code=404, detail="Client not found")
    return Client(**client_data)

# Order Routes
@api_router.post("/orders", response_model=Order)
async def create_order(
    order_data: OrderCreate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.DESIGNER, UserRole.COORDINATOR]))
):
    """Create new order with AI analysis"""
    # AI analysis
    ai_analysis = await analyze_order_with_ai(order_data.title, order_data.notes or "")
    
    order = Order(
        **order_data.dict(),
        created_by_user_id=current_user.id,
        ai_tags=ai_analysis.get("tags", []),
        ai_risk_flag=ai_analysis.get("risk_level") == "high"
    )
    
    await db.orders.insert_one(order.dict())
    
    # Create default production stages
    stages = ["Cutting", "Embroidery", "Stitching", "Finishing"]
    for stage_name in stages:
        stage = ProductionStage(
            order_id=order.id,
            stage_name=stage_name
        )
        await db.production_stages.insert_one(stage.dict())
    
    return order

@api_router.get("/orders", response_model=List[Order])
async def get_orders(status: Optional[str] = None, current_user: User = Depends(get_current_user)):
    """Get orders with optional status filter"""
    query = {}
    if status:
        query["status"] = status
    
    orders_cursor = db.orders.find(query).sort("created_at", -1)
    orders = await orders_cursor.to_list(1000)
    return [Order(**order) for order in orders]

@api_router.get("/orders/{order_id}", response_model=Order)
async def get_order(order_id: str, current_user: User = Depends(get_current_user)):
    """Get order by ID"""
    order_data = await db.orders.find_one({"id": order_id})
    if not order_data:
        raise HTTPException(status_code=404, detail="Order not found")
    return Order(**order_data)

# Production Stage Routes
@api_router.get("/orders/{order_id}/stages", response_model=List[ProductionStage])
async def get_order_stages(order_id: str, current_user: User = Depends(get_current_user)):
    """Get production stages for an order"""
    stages_cursor = db.production_stages.find({"order_id": order_id}).sort("created_at", 1)
    stages = await stages_cursor.to_list(100)
    return [ProductionStage(**stage) for stage in stages]

class StageStatusUpdate(BaseModel):
    status: ProductionStageStatus
    blocker_note: Optional[str] = None

@api_router.put("/stages/{stage_id}/status")
async def update_stage_status(
    stage_id: str,
    update_data: StageStatusUpdate,
    current_user: User = Depends(check_permissions([UserRole.ADMIN, UserRole.PRODUCTION_LEAD]))
):
    """Update production stage status"""
    update_fields = {"status": update_data.status}
    
    if update_data.status == ProductionStageStatus.IN_PROGRESS:
        update_fields["started_at"] = datetime.utcnow()
    elif update_data.status == ProductionStageStatus.DONE:
        update_fields["completed_at"] = datetime.utcnow()
    
    if update_data.blocker_note:
        update_fields["blocker_note"] = update_data.blocker_note
    
    result = await db.production_stages.update_one(
        {"id": stage_id},
        {"$set": update_fields}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Stage not found")
    
    return {"message": "Stage updated successfully"}

# Test route
@api_router.get("/")
async def root():
    return {"message": "Daryana Couture Ops API is running"}

# Include router
app.include_router(api_router)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
