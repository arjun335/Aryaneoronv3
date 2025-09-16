import express from 'express';
import cors from 'cors';
import OpenAI from 'openai';
import path from 'path';
import aiManager, { generateAIResponse, getAIProviderStatus, setAIProvider } from './lib/ai-providers.js';

const app = express();
// Use different port logic for development vs deployment
// In development, use BACKEND_PORT to avoid conflicts with frontend
// In deployment, use PORT to serve as single unified server
const port = process.env.REPLIT_DEPLOYMENT 
  ? Number(process.env.PORT) || 5000
  : Number(process.env.BACKEND_PORT) || 3001;

// AI Provider system initialized in ./lib/ai-providers.js
// Supports OpenAI, Gemini, and Ollama with automatic fallback

// Middleware
app.use(cors({
  origin: process.env.NODE_ENV === 'production' ? false : true, // Allow all origins in development
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    aiProviders: getAIProviderStatus()
  });
});

// AI Provider status endpoint
app.get('/api/ai/providers', (req, res) => {
  res.json({
    success: true,
    providers: getAIProviderStatus()
  });
});

// AI Provider selection endpoint (Admin only)
app.post('/api/ai/set-provider', (req, res) => {
  try {
    // Security: Require admin authorization in production
    if (process.env.REPLIT_DEPLOYMENT) {
      const adminToken = req.headers['x-admin-token'] || req.headers['authorization'];
      if (!adminToken || adminToken !== process.env.ADMIN_TOKEN) {
        return res.status(403).json({ 
          success: false, 
          error: 'Admin authorization required' 
        });
      }
    }
    
    const { provider } = req.body;
    if (!provider) {
      return res.status(400).json({ error: 'Provider name is required' });
    }
    
    setAIProvider(provider);
    res.json({
      success: true,
      message: `Primary provider set to ${provider}`
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

// AI Configuration info endpoint
app.get('/api/ai/config', (req, res) => {
  res.json({
    success: true,
    config: {
      primaryProvider: process.env.AI_PRIMARY_PROVIDER || 'openai',
      models: {
        openai: process.env.OPENAI_MODEL || 'gpt-4o',
        gemini: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        ollama: process.env.OLLAMA_MODEL || 'llama3.2'
      },
      ollama: {
        enabled: process.env.OLLAMA_ENABLED === 'true',
        host: process.env.OLLAMA_HOST || 'http://localhost:11434'
      }
    },
    providers: getAIProviderStatus()
  });
});

// AI Assistant endpoint
app.post('/api/ai/chat', async (req, res) => {
  try {
    const { message, context, missingInfo, attachments } = req.body;

    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    // Validate and sanitize inputs
    const sanitizedMessage = String(message).trim();
    const sanitizedContext = context || {};
    const sanitizedMissingInfo = Array.isArray(missingInfo) ? missingInfo : [];

    const prompt = `
You are Amazon Q Developer for SageMaker Canvas - an AI assistant that helps users build machine learning models through natural conversation.

Current Context:
${JSON.stringify(sanitizedContext, null, 2)}

Missing Critical Information:
${sanitizedMissingInfo.join(', ') || 'None'}

User Message: "${sanitizedMessage}"

Attachments: ${attachments ? JSON.stringify(attachments, null, 2) : 'None'}

Guidelines:
1. Be conversational and helpful like Amazon Q Developer
2. Ask clarifying questions when needed
3. Suggest specific next actions
4. Identify what information can be extracted from the user's message
5. Propose system actions to analyze data or classify problems

Respond with JSON:
{
  "message": "conversational response to the user",
  "suggestedActions": [
    {
      "id": "unique_id",
      "label": "User-friendly action text",
      "type": "question" | "action" | "analysis",
      "priority": "high" | "medium" | "low"
    }
  ],
  "systemActions": [
    {
      "type": "classify_problem" | "analyze_data" | "generate_architecture" | "suggest_metrics",
      "data": {}
    }
  ],
  "memoryUpdates": [
    {
      "key": "memory_key",
      "value": "extracted_value",
      "confidence": 0.8
    }
  ]
}
`;

    const systemPrompt = "You are Amazon Q Developer in SageMaker Canvas - a conversational AI assistant for machine learning. Be helpful, intelligent, and guide users through ML model building step by step.";
    
    const response = await generateAIResponse(prompt, {
      systemPrompt,
      requireJSON: true,
      temperature: 0.7,
      maxTokens: 2000
    });

    const aiResponse = JSON.parse(response.content || '{}');
    
    res.json({
      success: true,
      data: aiResponse
    });

  } catch (error) {
    console.error('Error in AI chat endpoint:', error);
    
    // Don't expose internal error details
    const errorMessage = error.message?.includes('API') 
      ? 'AI service temporarily unavailable. Please try again.'
      : 'An error occurred processing your request.';
    
    res.status(500).json({
      success: false,
      error: errorMessage
    });
  }
});

// Problem classification endpoint
app.post('/api/ai/classify-problem', async (req, res) => {
  try {
    const { problemDescription, datasetInfo } = req.body;

    if (!problemDescription) {
      return res.status(400).json({ error: 'Problem description is required' });
    }

    const prompt = `
Analyze this machine learning problem and classify it:

Problem Description: "${problemDescription}"
Dataset Info: ${datasetInfo ? JSON.stringify(datasetInfo, null, 2) : 'Not provided'}

Classify the problem and respond with JSON:
{
  "problemType": "binary_classification" | "multiclass_classification" | "regression" | "time_series_forecasting" | "clustering" | "anomaly_detection",
  "confidence": 0.0 to 1.0,
  "reasoning": "explanation of classification",
  "suggestedMetrics": ["metric1", "metric2"],
  "businessContext": "inferred business context",
  "suggestedFeatures": ["feature1", "feature2"],
  "dataRequirements": "what data is needed"
}
`;

    const systemPrompt = "You are an expert ML problem classifier. Analyze problems and suggest appropriate approaches.";
    
    const response = await generateAIResponse(prompt, {
      systemPrompt,
      requireJSON: true,
      temperature: 0.3,
      maxTokens: 1000
    });

    const classification = JSON.parse(response.content || '{}');
    
    res.json({
      success: true,
      data: classification
    });

  } catch (error) {
    console.error('Error in problem classification:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to classify problem'
    });
  }
});

// Dataset analysis endpoint
app.post('/api/ai/analyze-dataset', async (req, res) => {
  try {
    const { dataPreview, columnInfo } = req.body;

    if (!dataPreview) {
      return res.status(400).json({ error: 'Data preview is required' });
    }

    const prompt = `
Analyze this dataset for machine learning:

Data Preview: ${JSON.stringify(dataPreview, null, 2)}
Column Info: ${columnInfo ? JSON.stringify(columnInfo, null, 2) : 'Not provided'}

Provide analysis as JSON:
{
  "qualityIssues": ["issue1", "issue2"],
  "preprocessingSteps": [
    {
      "step": "step_name",
      "description": "what to do",
      "priority": "high" | "medium" | "low"
    }
  ],
  "insights": ["insight1", "insight2"],
  "recommendations": ["recommendation1", "recommendation2"],
  "dataQualityScore": 0.0 to 1.0,
  "readiness": "high" | "medium" | "low"
}
`;

    const systemPrompt = "You are a data quality expert. Analyze datasets and suggest preprocessing steps for machine learning.";
    
    const response = await generateAIResponse(prompt, {
      systemPrompt,
      requireJSON: true,
      temperature: 0.3,
      maxTokens: 1500
    });

    const analysis = JSON.parse(response.content || '{}');
    
    res.json({
      success: true,
      data: analysis
    });

  } catch (error) {
    console.error('Error in dataset analysis:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to analyze dataset'
    });
  }
});

// Target column suggestion endpoint
app.post('/api/ai/suggest-target', async (req, res) => {
  try {
    const { problemDescription, columnNames } = req.body;

    if (!problemDescription || !columnNames) {
      return res.status(400).json({ error: 'Problem description and column names are required' });
    }

    const prompt = `
Given this ML problem and available columns, suggest the most likely target column:

Problem: "${problemDescription}"
Available Columns: ${JSON.stringify(columnNames)}

Respond with JSON:
{
  "targetColumn": "suggested_column_name",
  "confidence": 0.0 to 1.0,
  "reasoning": "why this column was chosen",
  "alternatives": ["alt1", "alt2"]
}
`;

    const systemPrompt = "You are an expert at identifying target variables for machine learning problems.";
    
    const response = await generateAIResponse(prompt, {
      systemPrompt,
      requireJSON: true,
      temperature: 0.3,
      maxTokens: 500
    });

    const suggestion = JSON.parse(response.content || '{}');
    
    res.json({
      success: true,
      data: suggestion
    });

  } catch (error) {
    console.error('Error in target column suggestion:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to suggest target column'
    });
  }
});

// Architecture generation endpoint
app.post('/api/ai/generate-architecture', async (req, res) => {
  try {
    const { problemType, targetColumn, featureColumns, datasetInfo, businessContext } = req.body;

    if (!problemType || !targetColumn || !featureColumns) {
      return res.status(400).json({ error: 'Problem type, target column, and feature columns are required' });
    }

    const prompt = `
Generate a neural network architecture for this machine learning problem using BlockDL's visual format.

Problem Details:
- Type: ${problemType}
- Target: ${targetColumn}
- Features: ${featureColumns.join(', ')}
- Dataset: ${JSON.stringify(datasetInfo, null, 2)}
- Context: ${businessContext || 'Not provided'}

Create nodes and edges for a React Flow visualization. Include:
1. Input layer with correct shape
2. Appropriate hidden layers for the problem complexity
3. Output layer suitable for the problem type
4. Proper connections between layers

Respond with JSON:
{
  "nodes": [
    {
      "id": "node_id",
      "type": "layerNode",
      "position": { "x": number, "y": number },
      "data": {
        "layerType": "Input" | "Dense" | "Dropout" | "Conv2D" | "LSTM" | "Output",
        "parameters": {
          "units": number,
          "activation": "string",
          "dropout": number
        },
        "label": "Layer Name"
      }
    }
  ],
  "edges": [
    {
      "id": "edge_id",
      "source": "source_node_id",
      "target": "target_node_id",
      "type": "deletableEdge"
    }
  ],
  "explanation": "detailed explanation of the architecture choices and rationale"
}

Guidelines:
- Input layer should match feature count (${featureColumns.length} features)
- For classification: use softmax/sigmoid output activation
- For regression: use linear output activation
- Include dropout for regularization if dataset is small
- Use appropriate layer sizes based on problem complexity
- Position nodes in a logical flow from left to right
`;

    const systemPrompt = "You are an expert neural network architect. Generate appropriate architectures for machine learning problems using React Flow node structure.";
    
    const response = await generateAIResponse(prompt, {
      systemPrompt,
      requireJSON: true,
      temperature: 0.3,
      maxTokens: 2500
    });

    const architecture = JSON.parse(response.content || '{}');
    
    res.json({
      success: true,
      data: architecture
    });

  } catch (error) {
    console.error('Error in architecture generation:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate architecture'
    });
  }
});

// Serve static frontend files in production (when built)
if (process.env.REPLIT_DEPLOYMENT) {
  app.use(express.static('dist'));
  
  // SPA fallback - serve index.html for all non-API routes
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
    } else {
      res.status(404).json({ error: 'API endpoint not found' });
    }
  });
}

// Start the server
// Bind to 0.0.0.0 to allow external access (required for Replit)
app.listen(port, '0.0.0.0', () => {
  console.log(`🚀 AI Assistant API server running on port ${port}`);
  console.log(`📊 Health check available at: http://localhost:${port}/health`);
  if (process.env.REPLIT_DEPLOYMENT) {
    console.log(`🌐 Production mode: serving frontend and API from same origin`);
  } else {
    console.log(`🔧 Development mode: backend only on port ${port}`);
  }
});

export default app;