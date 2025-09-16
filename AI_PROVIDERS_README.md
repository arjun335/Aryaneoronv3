# AI Provider Configuration Guide

BlockDL now supports multiple AI providers with automatic fallback functionality. When one provider fails (e.g., quota exceeded), the system automatically tries the next available provider.

## Supported Providers

### 1. OpenAI (Primary)
- **API Key**: `OPENAI_API_KEY`
- **Model**: `OPENAI_MODEL` (default: `gpt-4o`)
- **Best for**: General purpose, high-quality responses

### 2. Google Gemini (Fallback)
- **API Key**: `GEMINI_API_KEY` 
- **Model**: `GEMINI_MODEL` (default: `gemini-2.5-flash`)
- **Best for**: Fast responses, multimodal capabilities

### 3. Ollama (Local Models)
- **Enable**: `OLLAMA_ENABLED=true`
- **Host**: `OLLAMA_HOST` (default: `http://localhost:11434`)
- **Model**: `OLLAMA_MODEL` (default: `llama3.2`)
- **Best for**: Privacy, offline usage, cost savings

## Configuration Options

### Provider Selection
```bash
# Set primary provider (openai, gemini, ollama)
AI_PRIMARY_PROVIDER=openai
```

### Model Selection
```bash
# OpenAI Models
OPENAI_MODEL=gpt-4o          # Default, reliable
OPENAI_MODEL=gpt-4o-mini     # Faster, cheaper
OPENAI_MODEL=gpt-4           # Previous generation

# Gemini Models  
GEMINI_MODEL=gemini-2.5-flash    # Default, fast
GEMINI_MODEL=gemini-2.5-pro      # Better reasoning
GEMINI_MODEL=gemini-2.0-flash    # Latest features

# Ollama Models (requires local Ollama installation)
OLLAMA_MODEL=llama3.2        # Default
OLLAMA_MODEL=codellama       # Code-focused
OLLAMA_MODEL=mistral         # Alternative option
```

## API Endpoints

### Check Provider Status
```bash
GET /api/ai/providers
```
Returns the status of all configured providers.

### Change Primary Provider
```bash
POST /api/ai/set-provider
{
  "provider": "gemini"
}
```

### Health Check (includes AI status)
```bash
GET /health
```

## Automatic Fallback Behavior

1. **Primary Provider**: Always tries the configured primary provider first
2. **Rate Limiting**: If a provider returns 429 (quota exceeded), it's temporarily disabled for 5 minutes
3. **Fallback Order**: Tries providers in order: Primary → Secondary → Tertiary
4. **Error Handling**: If all providers fail, returns detailed error information

## Setup Instructions

### For Development
1. Set up API keys in Replit Secrets
2. Optionally configure model preferences
3. Test with `/health` endpoint

### For Production
1. Ensure API keys are set in deployment environment
2. Set `REPLIT_DEPLOYMENT=true` 
3. Configure preferred models for cost/performance balance

## Troubleshooting

### Common Issues
- **"All providers failed"**: Check API keys and network connectivity
- **Rate limiting**: Wait for cooldown or switch primary provider
- **JSON parsing errors**: Some models may need prompt adjustments

### Monitoring
- Check `/api/ai/providers` for real-time status
- Monitor logs for provider switching messages
- Use health endpoint for overall system status